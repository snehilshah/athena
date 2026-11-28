"""HTTP API used by the web interface (and later by AI tools).

Runs on 127.0.0.1 only. One review at a time runs in a background thread, so the CPU
is never loaded with parallel analyses.
"""

from __future__ import annotations

import hashlib
import io
import json
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import chess
import chess.pgn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import chesscom, db, openings
from . import tablebase as tb
from .config import settings
from .engine import Engine, Line
from .explain import explain as explain_move
from .review import review as review_game
from .winprob import format_cp

app = FastAPI(title="Athena", docs_url="/api/docs", openapi_url="/api/openapi.json")
_db_lock = threading.Lock()
_conn = db.connect()


def _q(sql: str, args: tuple = ()) -> list[dict]:
    with _db_lock:
        return [dict(r) for r in _conn.execute(sql, args).fetchall()]


def _exec(sql: str, args: tuple = ()) -> None:
    with _db_lock:
        _conn.execute(sql, args)
        _conn.commit()


# ---------------------------------------------------------------- shared engine

class EngineService:
    """One Stockfish process for the whole app. Each analysis takes the lock, so a running game
    review and live Explore requests interleave instead of starting a second engine (no extra CPU)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._engine: Engine | None = None

    def _get(self) -> Engine:
        if self._engine is None:
            self._engine = Engine(db.connect())
        return self._engine

    def analyse(self, board: chess.Board, nodes: int | None = None, multipv: int | None = None) -> list[Line]:
        with self._lock:
            lines = self._get().analyse(board, nodes=nodes, multipv=multipv)
            self._get().commit()
            return lines

    def commit(self) -> None:
        with self._lock:
            self._get().commit()


engine_service = EngineService()


# ---------------------------------------------------------------- review jobs

@dataclass
class Job:
    id: str
    game_id: str
    status: str = "queued"          # queued | running | done | error
    done: int = 0
    total: int = 0
    error: str | None = None
    created: float = field(default_factory=time.time)


_jobs: dict[str, Job] = {}
_queue_lock = threading.Lock()      # only one engine job at a time


def _run_job(job: Job, pgn: str) -> None:
    with _queue_lock:
        job.status = "running"
        try:
            def progress(i: int, n: int) -> None:
                job.done, job.total = i, n
            rv = review_game(pgn, engine_service, settings().chesscom_username, progress=progress)  # type: ignore[arg-type]
            conn = db.connect()
            conn.execute("INSERT OR REPLACE INTO reviews(game_id, created, data) VALUES (?, ?, ?)",
                         (job.game_id, int(time.time()), json.dumps(rv.to_dict(), separators=(",", ":"))))
            conn.commit()
            conn.close()
            job.status = "done"
        except Exception as ex:  # noqa: BLE001
            job.status, job.error = "error", str(ex)


# ---------------------------------------------------------------- models

class ImportPgn(BaseModel):
    pgn: str


class AnalyseReq(BaseModel):
    fen: str
    multipv: int = 3


class ExplainReq(BaseModel):
    fen: str      # position before the move
    uci: str


def _board(fen: str) -> chess.Board:
    try:
        b = chess.Board(fen)
    except ValueError as ex:
        raise HTTPException(400, f"Bad FEN: {ex}") from ex
    if not b.is_valid():
        raise HTTPException(400, "That position isn't legal.")
    return b


def _line_json(board: chess.Board, line: Line) -> dict:
    return {"uci": [m.uci() for m in line.pv[:12]], "san": board.san(line.move), "cp": line.cp,
            "eval": format_cp(line.cp if board.turn == chess.WHITE else -line.cp),  # White's view, like the eval bar
            "win": round(line.win, 1)}


def _game_row(game_id: str) -> dict:
    rows = _q("SELECT * FROM games WHERE id = ?", (game_id,))
    if not rows:
        raise HTTPException(404, "game not found")
    return rows[0]


def _summary(r: dict, user: str, reviewed: set[str]) -> dict:
    white = (r["white"] or "").lower() == user.lower()
    black = (r["black"] or "").lower() == user.lower()
    you = "white" if white else "black" if black else None
    res = r["result"]
    outcome = None
    if you:
        outcome = "draw" if res == "1/2-1/2" else "win" if (res == "1-0") == white else "loss"
    return {"id": r["id"], "source": r["source"], "url": r["url"], "white": r["white"], "black": r["black"],
            "white_elo": r["white_elo"], "black_elo": r["black_elo"], "result": res, "time_class": r["time_class"],
            "end_time": r["end_time"], "you": you, "outcome": outcome, "reviewed": r["id"] in reviewed}


# ---------------------------------------------------------------- routes

@app.get("/api/health")
def health() -> dict:
    s = settings()
    return {"user": s.chesscom_username, "threads": s.threads, "nodes": s.nodes,
            "tablebases": len(list(s.syzygy_dir.glob("*.rtbw"))) if s.syzygy_dir.exists() else 0}


@app.get("/api/games")
def list_games(limit: int = 100) -> list[dict]:
    user = settings().chesscom_username
    reviewed = {r["game_id"] for r in _q("SELECT game_id FROM reviews")}
    rows = _q("SELECT * FROM games ORDER BY end_time DESC LIMIT ?", (limit,))
    return [_summary(r, user, reviewed) for r in rows]


@app.post("/api/games/sync")
def sync_games(months: int = 3) -> dict:
    with _db_lock:
        n = chesscom.sync(_conn, settings().chesscom_username, max_months=months)
        _conn.commit()
    return {"added": n}


@app.post("/api/games/import")
def import_pgn(body: ImportPgn) -> dict:
    game = chess.pgn.read_game(io.StringIO(body.pgn))
    if game is None or not list(game.mainline_moves()):
        raise HTTPException(400, "Could not read any moves from that PGN.")
    h = game.headers
    gid = "pgn:" + hashlib.sha1(body.pgn.strip().encode()).hexdigest()[:12]
    elo = lambda k: int(h[k]) if h.get(k, "").isdigit() else None  # noqa: E731
    end = int(time.time())
    _exec("""INSERT OR IGNORE INTO games(id, source, url, white, black, white_elo, black_elo, result, time_class,
                                       end_time, pgn) VALUES (?, 'pgn', ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
          (gid, h.get("Link") or h.get("Site"), h.get("White", "?"), h.get("Black", "?"), elo("WhiteElo"),
           elo("BlackElo"), h.get("Result", "*"), None, end, body.pgn))
    return {"id": gid}


@app.get("/api/games/{game_id}")
def get_game(game_id: str) -> dict:
    """Game moves with the position after each move (works before any analysis)."""
    r = _game_row(game_id)
    game = chess.pgn.read_game(io.StringIO(r["pgn"]))
    board = game.board()
    moves = []
    for i, m in enumerate(game.mainline_moves(), start=1):
        label = f"{board.fullmove_number}." if board.turn == chess.WHITE else f"{board.fullmove_number}..."
        san = board.san(m)
        board.push(m)
        moves.append({"ply": i, "label": label, "san": san, "uci": m.uci(), "fen_after": board.fen()})
    summary = _summary(r, settings().chesscom_username, set())
    review = _q("SELECT data FROM reviews WHERE game_id = ?", (game_id,))
    return {**summary, "start_fen": game.board().fen(), "headers": dict(game.headers), "moves": moves,
            "review": json.loads(review[0]["data"]) if review else None}


@app.post("/api/games/{game_id}/review")
def start_review(game_id: str) -> dict:
    r = _game_row(game_id)
    for j in _jobs.values():
        if j.game_id == game_id and j.status in ("queued", "running"):
            return j.__dict__
    job = Job(uuid.uuid4().hex[:10], game_id)
    _jobs[job.id] = job
    threading.Thread(target=_run_job, args=(job, r["pgn"]), daemon=True).start()
    return job.__dict__


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str) -> dict:
    job = _jobs.get(job_id)
    if not job:
        raise HTTPException(404, "job not found")
    return job.__dict__


@app.post("/api/analyse")
def analyse(body: AnalyseReq) -> dict:
    """Engine lines + opening name + exact tablebase results for one position (Explore page)."""
    board = _board(body.fen)
    out: dict = {"fen": board.fen(), "turn": "white" if board.turn else "black", "lines": [], "opening": None,
                 "tablebase": None, "game_over": None}
    if board.is_game_over():
        out["game_over"] = board.result(claim_draw=True)
    else:
        lines = engine_service.analyse(board, multipv=max(1, min(5, body.multipv)))
        out["lines"] = [_line_json(board, l) for l in lines]
    if op := openings.lookup(board):
        out["opening"] = {"eco": op.eco, "name": op.name}
    if tb.in_range(board) and not board.is_game_over():
        res = tb.move_results(board)
        best = max(res.values()) if res else None
        out["tablebase"] = {
            "result": tb.simple(best),
            "moves": sorted(({"san": board.san(m), "uci": m.uci(), "result": tb.simple(r)} for m, r in res.items()),
                            key=lambda x: {"win": 0, "draw": 1, "loss": 2}[x["result"]]),
        }
    return out


@app.post("/api/explain")
def explain_endpoint(body: ExplainReq) -> dict:
    """Why a move is good or bad, in any position (same explainer as game review)."""
    board = _board(body.fen)
    try:
        move = chess.Move.from_uci(body.uci)
    except ValueError as ex:
        raise HTTPException(400, "Bad move") from ex
    if move not in board.legal_moves:
        raise HTTPException(400, "Illegal move")
    before = engine_service.analyse(board)
    after_board = board.copy()
    after_board.push(move)
    after = engine_service.analyse(after_board) if not after_board.is_game_over() else []
    ply = (board.fullmove_number - 1) * 2 + (1 if board.turn == chess.WHITE else 2)
    exp = explain_move(board, move, before, after, ply=ply)
    return {**exp.to_dict(), "fen_before": board.fen(), "fen_after": after_board.fen(), "uci": move.uci(),
            "label": f"{board.fullmove_number}." if board.turn == chess.WHITE else f"{board.fullmove_number}...",
            "ply": ply}


# ---------------------------------------------------------------- frontend (built files)

_dist = settings().root / "frontend" / "dist"
if _dist.exists():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        f = _dist / path
        return FileResponse(f if path and f.is_file() and Path(f).resolve().is_relative_to(_dist) else _dist / "index.html")
