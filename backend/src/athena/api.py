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

from . import ai, chesscom, db, elite, endgames, explorer, openings, plans, repertoire, tactics
from . import tablebase as tb
from .maia import maia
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

    def analyse(self, board: chess.Board, nodes: int | None = None, multipv: int | None = None,
                cache: bool = True) -> list[Line]:
        with self._lock:
            lines = self._get().analyse(board, nodes=nodes, multipv=multipv, cache=cache)
            if cache:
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
    engine: bool = True   # False: tablebase/opening info only (no CPU)


class NodeReq(BaseModel):
    color: str            # whose repertoire: "white" | "black"
    moves: list[str] = []  # UCI from the start position


class MaiaReq(BaseModel):
    moves: list[str] = []
    rating: int = 1100


class EgMoveReq(BaseModel):
    fen: str
    uci: str
    you: str = "white"
    goal: str = "win"
    your_moves: int = 0   # your moves played so far in this drill
    hold: int = 10


class FenReq(BaseModel):
    fen: str


class ExplainReq(BaseModel):
    fen: str      # position before the move
    uci: str
    names: bool = False  # free board: "White"/"Black" instead of "you"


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
    elif body.engine:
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
    d = exp.to_dict()
    if body.names:  # both sides are yours (free board): say "White"/"Black", not "you"
        from .explain import third_person
        for k in ("reasons", "answer_reasons", "punish_reasons"):
            d[k] = [third_person(r, board.turn) for r in d[k]]
        d["headline"] = third_person(d["headline"], board.turn) if d.get("headline") else d.get("headline")
    return {**d, "fen_before": board.fen(), "fen_after": after_board.fen(), "uci": move.uci(),
            "label": f"{board.fullmove_number}." if board.turn == chess.WHITE else f"{board.fullmove_number}...",
            "ply": ply}


# ---------------------------------------------------------------- openings

_rep_cache: dict[str, object] = {"count": -1, "rep": None}


def _repertoire() -> repertoire.Repertoire:
    n = _q("SELECT count(*) AS n FROM games")[0]["n"]
    if _rep_cache["count"] != n:
        with _db_lock:
            _rep_cache["rep"] = repertoire.build(_conn, settings().chesscom_username)
        _rep_cache["count"] = n
    return _rep_cache["rep"]  # type: ignore[return-value]


def _engine_lines(board: chess.Board) -> list[Line]:
    """Cloud eval from Lichess when it has one (no CPU here), else our own Stockfish."""
    with _db_lock:
        cloud = explorer.cloud_eval(_conn, board)
    if cloud:
        lines = [Line([chess.Move.from_uci(u) for u in pv], cp) for pv, cp in cloud if pv]
        return sorted(lines, key=lambda l: l.cp, reverse=True)
    return engine_service.analyse(board)


def _play(moves: list[str]) -> tuple[chess.Board, list[chess.Move]]:
    board = chess.Board()
    played = []
    for u in moves:
        try:
            m = chess.Move.from_uci(u)
        except ValueError as ex:
            raise HTTPException(400, f"Bad move {u}") from ex
        if m not in board.legal_moves:
            raise HTTPException(400, f"Illegal move {u}")
        board.push(m)
        played.append(m)
    return board, played


_myop_cache: dict[str, object] = {"count": -1, "data": []}


@app.get("/api/openings/mine")
def openings_mine() -> list[dict]:
    """Your openings by colour, most played first, with the moves that reach each one."""
    n = _q("SELECT count(*) AS n FROM games")[0]["n"]
    if _myop_cache["count"] != n:
        with _db_lock:
            _myop_cache["data"] = repertoire.my_openings(_conn, settings().chesscom_username)
        _myop_cache["count"] = n
    return _myop_cache["data"]  # type: ignore[return-value]


class WhyReq(BaseModel):
    moves: list[str] = []
    usual: str | None = None      # UCI of the move you usually play here, if any


def _short(reasons: list[str]) -> list[str]:
    """Drop headers and number-heavy lines; keep plain one-liners."""
    return [r for r in reasons if not r.endswith(":") and not r.startswith(("Eval ", "Other good moves", "No material"))
            and "possible moves" not in r]


def _what_if(after: chess.Board, me: chess.Color, limit: int = 3) -> list[dict]:
    """The opponent's natural answers to our move (takes, checks, attacks on our pieces) and how we meet each one.
    This is the "but can't they just…?" question a beginner asks about the best move."""
    from . import features as F
    from .explain import what_move_does
    cands: list[tuple[int, chess.Move]] = []
    last = after.peek().to_square if after.move_stack else None
    for m in after.legal_moves:
        mover = F.piece_value(after.piece_at(m.from_square))
        safe = not after.is_attacked_by(me, m.to_square)
        if after.is_capture(m):
            victim = F.piece_value(after.piece_at(m.to_square) or chess.Piece(chess.PAWN, me))
            if m.to_square == last:
                score = 100 + victim                    # taking back: the first thing anyone looks at
            elif victim >= mover or safe:
                score = 50 + victim                     # a capture that doesn't just lose the piece
            else:
                continue
        elif after.gives_check(m) and safe:
            score = 30
        else:
            b2 = after.copy(stack=False)
            b2.push(m)
            if not safe and mover > 1:
                continue
            hit = [F.piece_value(b2.piece_at(sq)) for sq in b2.attacks(m.to_square)
                   if b2.color_at(sq) == me and b2.piece_type_at(sq) != chess.KING
                   and (F.piece_value(b2.piece_at(sq)) > mover or not b2.is_attacked_by(me, sq))]
            score = 10 + max(hit) if hit else 0
        if score:
            cands.append((score, m))
    cands.sort(key=lambda t: -t[0])
    out = []
    for _, m in cands[:limit]:
        b2 = after.copy(stack=False)
        said = what_move_does(after, m, after.turn)
        does = [x for x in said if x.startswith(("Threatens", "Attacks", "Fork"))] or said[:1]
        san = after.san(m)
        b2.push(m)
        if b2.is_game_over():
            continue
        lines = engine_service.analyse(b2, nodes=400_000, multipv=1)
        if not lines:
            continue
        ans = lines[0]
        good = ans.cp >= -50  # from our side (we're to move): still fine for us
        why = what_move_does(b2, ans.move, me)
        if b2.is_capture(ans.move) and ans.move.to_square == m.to_square:
            # just taking back what they took: say so, not "wins a piece"
            why = ["Takes back."] + [w for w in why if not w.startswith(("Wins", "Trades", "Takes back"))]
        why = why[:2]
        out.append({
            "reply": san, "reply_uci": m.uci(), "does": does[0] if does else None,
            "answer": b2.san(ans.move), "answer_uci": ans.move.uci(),
            "why": why,
            "line": [x.uci() for x in ans.pv[:6]], "ok": good,
            "eval": format_cp(ans.cp if b2.turn == chess.WHITE else -ans.cp),
        })
    return out


class FenOnly(BaseModel):
    fen: str


@app.post("/api/position/next")
def position_next(body: FenOnly) -> dict:
    """What now, for the side to move: dangers, chances, the best move and why, and how replies to it are met."""
    from . import features as F
    from .explain import what_move_does
    try:
        board = chess.Board(body.fen)
    except ValueError as ex:
        raise HTTPException(400, "Bad FEN") from ex
    me = board.turn
    side, other = ("White", "Black") if me == chess.WHITE else ("Black", "White")
    out: dict = {"turn": side.lower(), "check": board.is_check(), "over": board.is_game_over(),
                 "dangers": [], "chances": [], "best": None, "also": []}
    if board.is_game_over():
        return out
    if not board.is_check():
        for t in F.threats(board, not me)[:2]:
            out["dangers"].append(f"{other} threatens {t.text(board)}.")
    for t in F.threats(board, me)[:2]:
        if t.mate:
            out["chances"].append(f"Checkmate: {t.san}!")
        else:
            out["chances"].append(f"You can win the {F.describe(board, t.move.to_square)} ({t.san}).")
    lines = _engine_lines(board)
    if lines:
        best = lines[0].move
        after = board.copy(stack=False)
        after.push(best)
        out["best"] = {"san": board.san(best), "uci": best.uci(), "why": what_move_does(board, best, me)[:3],
                       "line": [m.uci() for m in lines[0].pv[:8]],
                       "what_if": _what_if(after, me) if not after.is_game_over() else []}
        out["also"] = [{"san": board.san(l.move), "uci": l.move.uci()} for l in lines[1:3] if lines[0].win - l.win <= 5]
    return out


@app.post("/api/openings/why")
def opening_why(body: WhyReq) -> dict:
    """Why the engine's move is best here, in a few plain words; and what's wrong with your usual move."""
    from .explain import what_move_does
    board, _ = _play(body.moves)
    if board.is_game_over():
        return {"best": None, "usual": None}
    lines = _engine_lines(board)
    if not lines:
        return {"best": None, "usual": None}
    best = lines[0].move
    after_best = board.copy(stack=False)
    after_best.push(best)
    out: dict = {"best": {"san": board.san(best), "uci": best.uci(), "why": what_move_does(board, best, board.turn)[:3],
                          "what_if": _what_if(after_best, board.turn) if not after_best.is_game_over() else []},
                 "usual": None}
    if body.usual and body.usual != best.uci():
        mv = chess.Move.from_uci(body.usual)
        if mv in board.legal_moves:
            after = board.copy()
            after.push(mv)
            al = _engine_lines(after) if not after.is_game_over() else []
            e = explain_move(board, mv, lines, al, ply=len(body.moves) + 1)
            d = e.to_dict()
            out["usual"] = {"san": e.san, "uci": body.usual, "loss": round(e.loss), "why": _short(d["punish_reasons"])[:2]}
    return out


@app.get("/api/openings/search")
def openings_search(q: str) -> list[dict]:
    """Any named opening, by name: 'berlin', 'london', 'kings indian'..."""
    return openings.search(q)


@app.post("/api/openings/node")
def opening_node(body: NodeReq) -> dict:
    """Everything about one position of your repertoire: your games, masters, players at your rating, engine."""
    board, _ = _play(body.moves)
    color = "white" if body.color == "white" else "black"
    your_turn = (board.turn == chess.WHITE) == (color == "white")
    rep = _repertoire()
    node = rep.node(color, board)

    with _db_lock:
        masters = explorer.masters(_conn, board)
        band = explorer.rating_band(_conn, board)
    lines = _engine_lines(board) if not board.is_game_over() else []

    rows: dict[str, dict] = {}

    def row(uci: str) -> dict:
        if uci not in rows:
            m = chess.Move.from_uci(uci)
            rows[uci] = {"uci": uci, "san": board.san(m), "you": None, "masters": None, "band": None, "elite": None,
                         "engine": None, "tags": []}
        return rows[uci]

    if node:
        for uci, ms in node.moves.items():
            row(uci)["you"] = {"games": ms.games, "score": round(100 * ms.points / ms.games)}
    for m in masters[:8]:
        row(m["uci"])["masters"] = {k: m[k] for k in ("share", "score", "games")}
    for m in (band or [])[:8]:
        row(m["uci"])["band"] = {k: m[k] for k in ("share", "score", "games")}
    strong = elite.moves(board)
    for m in strong[:8]:
        row(m["uci"])["elite"] = {k: m[k] for k in ("share", "score", "games")}
    for i, l in enumerate(lines):
        r = row(l.move.uci())
        r["engine"] = {"eval": format_cp(l.cp if board.turn == chess.WHITE else -l.cp), "win": round(l.win, 1), "rank": i + 1}

    # rank: your moves first (most played), then engine, then masters share
    ordered = sorted(rows.values(), key=lambda r: (-(r["you"] or {}).get("games", 0), (r["engine"] or {}).get("rank", 9),
                                                   -(r["masters"] or {}).get("share", 0)))
    insights: list[str] = []
    best = lines[0] if lines else None
    if best:
        row(best.move.uci())["tags"].append("engine's choice")
    mine = [r for r in ordered if r["you"]]
    if your_turn and mine:
        usual = mine[0]
        usual["tags"].append("you usually play")
        if best and usual["uci"] != best.move.uci():
            after = board.copy()
            after.push(chess.Move.from_uci(usual["uci"]))
            if not after.is_game_over():
                al = _engine_lines(after)
                if al:
                    win_usual = 100 - al[0].win
                    loss = best.win - win_usual
                    if usual["engine"] is None:
                        usual["engine"] = {"eval": format_cp(al[0].cp if after.turn == chess.WHITE else -al[0].cp),
                                           "win": round(win_usual, 1), "rank": None}
                    if loss >= 5:
                        insights.append(f"Better than your usual {usual['san']}: {board.san(best.move)}.")
                    elif loss < 2:
                        insights.append(f"Your usual {usual['san']} is good. Keep it.")
    if not your_turn and node:
        weak = [r for r in ordered if r["you"] and r["you"]["games"] >= 5 and r["you"]["score"] <= 35]
        for r in weak[:2]:
            insights.append(f"You struggle against {r['san']}: {r['you']['score']}% in {r['you']['games']} games. Click it.")

    op = openings.lookup(board)
    # no name for this exact position: the last named opening on the way here, and the move that left it
    came_from = None
    if not op and body.moves:
        b, last, last_ply = chess.Board(), None, 0
        sans = []
        for i, u in enumerate(body.moves, start=1):
            m = chess.Move.from_uci(u)
            sans.append((f"{b.fullmove_number}." if b.turn == chess.WHITE else f"{b.fullmove_number}...") + b.san(m))
            b.push(m)
            if o := openings.lookup(b):
                last, last_ply = o, i
        if last:
            came_from = {"eco": last.eco, "name": last.name, "left_at": sans[last_ply] if last_ply < len(sans) else None}
    return {
        "fen": board.fen(), "turn": "white" if board.turn else "black", "your_turn": your_turn,
        "opening": {"eco": op.eco, "name": op.name} if op else None, "came_from": came_from,
        "reached": {"games": node.games, "score": round(100 * node.points / node.games)} if node else None,
        "total_games": rep.game_count, "moves": ordered[:12], "insights": insights,
        "eval": format_cp(best.cp if board.turn == chess.WHITE else -best.cp) if best else None,
        "white_win": round(best.win if board.turn == chess.WHITE else 100 - best.win, 1) if best else None,
        "band_available": band is not None, "masters_games": sum(m["games"] for m in masters),
        "elite_available": elite.available(), "elite_games": sum(m["games"] for m in strong),
    }


def _named(moves: list[str]) -> tuple[openings.Opening | None, bool]:
    """The opening this line is in: the position's own name, else the last named position on the way here.
    Second value: True if the exact position has the name."""
    b, last = chess.Board(), None
    for u in moves:
        b.push(chess.Move.from_uci(u))
        if o := openings.lookup(b):
            last = o
    here = openings.lookup(b)
    return (here, True) if here else (last, False)


@app.post("/api/openings/plan")
def opening_plan(body: NodeReq) -> dict:
    """What each side is aiming for here (written per opening), and how strong players usually carry on."""
    board, _ = _play(body.moves)
    op, _exact = _named(body.moves)
    p = plans.plan_for(op.name) if op else None
    line = elite.main_line(board, plies=10) if elite.available() else []
    steps, b = [], board.copy()
    for m in line:
        steps.append({"uci": m.uci(), "san": b.san(m), "side": "white" if b.turn else "black",
                      "label": f"{b.fullmove_number}." if b.turn == chess.WHITE else (f"{b.fullmove_number}…" if not steps else "")})
        b.push(m)
    here = elite.moves(board)
    return {
        "opening": op.name if op else None,
        "plan_for": p[0] if p else None,
        "white": p[1] if p else [], "black": p[2] if p else [],
        "line": steps, "elite_available": elite.available(), "elite_games": sum(m["games"] for m in here),
    }


@app.post("/api/maia")
def maia_policy(body: MaiaReq) -> list[dict]:
    """How likely a player of `rating` is to play each move (Maia). Used for realistic practice opponents."""
    board, played = _play(body.moves)
    try:
        pol = maia.policy(chess.Board(), played, body.rating)
    except RuntimeError as ex:
        raise HTTPException(503, str(ex)) from ex
    return [{"uci": m.uci(), "san": board.san(m), "p": round(p, 4)} for m, p in pol[:12]]


# ---------------------------------------------------------------- endgames

def _tb_board(fen: str) -> chess.Board:
    b = _board(fen)
    if not tb.in_range(b) and not b.is_game_over():
        raise HTTPException(400, "Endgame drills need 5 pieces or fewer (and no castling rights).")
    return b


@app.get("/api/endgames/lessons")
def eg_lessons() -> list[dict]:
    return [endgames.lesson_json(l) for l in endgames.LESSONS]


_eg_cache: dict[str, object] = {"count": -1, "data": []}


@app.get("/api/endgames/mine")
def eg_mine() -> list[dict]:
    """Endgame moments from your own games where a move changed the exact result."""
    n = _q("SELECT count(*) AS n FROM games")[0]["n"]
    if _eg_cache["count"] != n:
        with _db_lock:
            _eg_cache["data"] = endgames.mistakes_in_games(_conn, settings().chesscom_username)
        _eg_cache["count"] = n
    return _eg_cache["data"]  # type: ignore[return-value]


def _reply(board: chess.Board) -> dict | None:
    m = endgames.best_reply(board)
    if m is None:
        return None
    san = board.san(m)
    board.push(m)
    return {"uci": m.uci(), "san": san, "fen": board.fen()}


@app.post("/api/endgames/move")
def eg_move(body: EgMoveReq) -> dict:
    """Grade your move exactly, then (if you kept the result) let the perfect opponent answer."""
    board = _tb_board(body.fen)
    you = chess.WHITE if body.you == "white" else chess.BLACK
    try:
        move = chess.Move.from_uci(body.uci)
    except ValueError as ex:
        raise HTTPException(400, "Bad move") from ex
    if move not in board.legal_moves or board.turn != you:
        raise HTTPException(400, "Illegal move")
    g = endgames.grade(board, move)
    board.push(move)
    st = endgames.status(board, you, body.goal, body.your_moves + 1, body.hold)
    out = {"grade": g, "fen": board.fen(), "status": st, "reply": None}
    if st == "ongoing" and g["kept"]:
        out["reply"] = _reply(board)
        st = endgames.status(board, you, body.goal, body.your_moves + 1, body.hold)
        out["status"] = st
    return out


@app.post("/api/endgames/reply")
def eg_reply(body: FenReq) -> dict:
    """The tablebase opponent's move (used when it moves first, or after you continue past a mistake)."""
    board = _tb_board(body.fen)
    return {"reply": _reply(board)}


@app.post("/api/endgames/hint")
def eg_hint(body: FenReq) -> dict:
    board = _tb_board(body.fen)
    rm = endgames.ranked_moves(board)
    if not rm:
        return {"best": None, "keepers": []}
    best = rm[0]
    keepers = [board.san(m) for m, r, _ in rm if tb.simple(r) == tb.simple(best[1])]
    return {"best": {"uci": best[0].uci(), "san": board.san(best[0])}, "result": tb.simple(best[1]), "keepers": keepers[:8]}


class EgGradeReq(BaseModel):
    fen: str
    uci: str


@app.post("/api/endgames/grade")
def eg_grade(body: EgGradeReq) -> dict:
    """Free analysis: grade a move for whichever side is to move (no opponent reply)."""
    board = _tb_board(body.fen)
    try:
        move = chess.Move.from_uci(body.uci)
    except ValueError as ex:
        raise HTTPException(400, "Bad move") from ex
    if move not in board.legal_moves:
        raise HTTPException(400, "Illegal move")
    g = endgames.grade(board, move)
    board.push(move)
    return {"grade": g, "fen": board.fen()}


@app.post("/api/endgames/position")
def eg_position(body: FenReq) -> dict:
    """Free analysis: exact result of the position and of every legal move (best first)."""
    board = _tb_board(body.fen)
    over = None
    if board.is_checkmate():
        over = "checkmate"
    elif board.is_stalemate():
        over = "stalemate"
    elif board.is_insufficient_material():
        over = "insufficient material"
    moves = [{"uci": m.uci(), "san": board.san(m), "result": tb.simple(r)} for m, r, _ in endgames.ranked_moves(board)]
    return {"turn": "white" if board.turn == chess.WHITE else "black", "game_over": over,
            "result": moves[0]["result"] if moves else None, "moves": moves}


# ---------------------------------------------------------------- tactics

with _db_lock:
    tactics.connect_schema(_conn)


@dataclass
class TacticsTask:
    """The one background tactics task: building the Lichess set, or scanning your games for puzzles."""
    kind: str = ""                 # import | scan
    status: str = "idle"           # idle | running | done | stopped | error
    done: int = 0
    total: int = 0
    found: int = 0
    error: str | None = None
    stop: bool = False


_tt = TacticsTask()


def _tt_json() -> dict:
    return {k: v for k, v in _tt.__dict__.items() if k != "stop"}


def _run_import() -> None:
    conn = db.connect()
    try:
        def progress(n: int) -> None:
            _tt.done = n
        r = tactics.import_lichess(conn, settings().chesscom_username, progress)
        _tt.found, _tt.status = r.kept, "done"
    except Exception as ex:  # noqa: BLE001
        _tt.status, _tt.error = "error", str(ex)
    finally:
        conn.close()


def _run_scan(limit: int) -> None:
    conn = db.connect()
    try:
        tactics.connect_schema(conn)
        games = tactics.games_to_scan(conn, limit)
        _tt.total = len(games)
        user = settings().chesscom_username
        for i, g in enumerate(games):
            if _tt.stop:
                _tt.status = "stopped"
                return
            with _queue_lock:                 # a game review waits for at most one game's scan
                rows = tactics.scan_game(engine_service, g, user)  # type: ignore[arg-type]
            tactics.save_scanned(conn, g["id"], rows)
            _tt.done, _tt.found = i + 1, _tt.found + len(rows)
            time.sleep(0.5)                   # breathing room: keeps the CPU (and fans) calmer
        _tt.status = "done"
    except Exception as ex:  # noqa: BLE001
        _tt.status, _tt.error = "error", str(ex)
    finally:
        conn.close()


def _start(kind: str, target, *args) -> dict:
    if _tt.status == "running":
        return _tt_json()
    _tt.__init__(kind=kind, status="running")  # type: ignore[misc]
    threading.Thread(target=target, args=args, daemon=True).start()
    return _tt_json()


class TacticsNextReq(BaseModel):
    mode: str = "mix"            # mix | mine | opening | theme | retry
    value: str | None = None
    exclude: str | None = None


class TacticsResultReq(BaseModel):
    id: str
    solved: bool


@app.get("/api/tactics")
def tactics_overview() -> dict:
    with _db_lock:
        return {**tactics.overview(_conn), "task": _tt_json()}


@app.post("/api/tactics/import")
def tactics_import() -> dict:
    if not settings().puzzles_file.exists():
        raise HTTPException(400, "The Lichess puzzle database isn't downloaded.")
    return _start("import", _run_import)


@app.post("/api/tactics/scan")
def tactics_scan(games: int = 50) -> dict:
    return _start("scan", _run_scan, max(1, min(600, games)))


@app.post("/api/tactics/stop")
def tactics_stop() -> dict:
    _tt.stop = True
    return _tt_json()


@app.post("/api/tactics/next")
def tactics_next(body: TacticsNextReq) -> dict:
    with _db_lock:
        p = tactics.pick(_conn, body.mode, body.value, body.exclude)
        return {"puzzle": tactics.puzzle_json(_conn, p) if p else None}


@app.get("/api/tactics/puzzle/{puzzle_id:path}")
def tactics_puzzle(puzzle_id: str) -> dict:
    rows = _q("SELECT * FROM puzzles WHERE id = ?", (puzzle_id,))
    if not rows:
        raise HTTPException(404, "puzzle not found")
    with _db_lock:
        return tactics.puzzle_json(_conn, rows[0])


@app.post("/api/tactics/result")
def tactics_result(body: TacticsResultReq) -> dict:
    with _db_lock:
        return tactics.record(_conn, body.id, body.solved)


# ---------------------------------------------------------------- AI assistants (MCP / "Copy for AI")

class ScreenCtx(BaseModel):
    """What the user is looking at, sent by the web app as it changes. Kept in memory only."""
    page: str
    title: str = ""
    fen: str
    start_fen: str | None = None   # with `moves`: the line that led to `fen`
    moves: list[str] = []
    you: str | None = None          # the side the user plays here, if any
    notes: list[str] = []           # what the panel currently says
    spoiler_free: bool = False      # puzzle / drill in progress: hint, don't solve
    link: str | None = None
    question: str | None = None


_screen: dict = {}


@app.post("/api/ai/context")
def set_context(body: ScreenCtx) -> dict:
    global _screen
    _screen = {**body.model_dump(), "updated": int(time.time())}
    return {"ok": True}


@app.get("/api/ai/context")
def get_context() -> dict:
    return _screen


def _facts(ctx: dict, engine: bool = True) -> dict:
    from .explain import line_text
    board = _board(ctx["fen"])
    moves_txt, before, _after = ai.san_line(ctx.get("start_fen"), ctx.get("moves") or [])
    facts: dict = {"fen": board.fen(), "moves": moves_txt or None, "opening": None, "lines": [], "tablebase": None,
                   "game_over": board.result(claim_draw=True) if board.is_game_over() else None, "last_move": None}
    if op := openings.lookup(board):
        facts["opening"] = f"{op.name} ({op.eco})"
    if engine and not board.is_game_over():
        facts["lines"] = [{"eval": format_cp(l.cp if board.turn == chess.WHITE else -l.cp), "line": line_text(board, l.pv[:8])}
                          for l in engine_service.analyse(board, multipv=3)]
    if tb.in_range(board) and not board.is_game_over():
        res = tb.move_results(board)
        best = max(res.values()) if res else None
        facts["tablebase"] = {"result": tb.simple(best),
                              "moves": [{"san": board.san(m), "result": tb.simple(r)} for m, r in res.items()]}
    if engine and before and ctx.get("moves"):
        e = explain_endpoint(ExplainReq(fen=before, uci=ctx["moves"][-1]))
        facts["last_move"] = {k: e.get(k) for k in ("san", "color", "judgement", "win_before", "win_after", "best",
                                                    "headline", "reasons", "punish_reasons", "refutation")}
    return facts


def _level() -> str:
    """'a beginner (about 457 rapid on chess.com)', from the latest rapid game."""
    u = settings().chesscom_username
    r = _q("""SELECT CASE WHEN lower(white) = lower(?) THEN white_elo ELSE black_elo END AS elo FROM games
              WHERE time_class = 'rapid' AND (lower(white) = lower(?) OR lower(black) = lower(?))
              ORDER BY end_time DESC LIMIT 1""", (u, u, u))
    elo = r[0]["elo"] if r and r[0]["elo"] else None
    if not elo:
        return "a club player"
    word = "a beginner" if elo < 900 else "an improving club player" if elo < 1500 else "a strong club player"
    return f"{word} (about {elo} rapid on chess.com)"


@app.get("/api/ai/brief")
def ai_brief(engine: bool = True, tools: bool = False, question: str = "") -> dict:
    """The current screen with engine facts, as data and as a ready-to-paste markdown prompt.
    tools=True: worded for an assistant that can call Athena's MCP tools."""
    if not _screen:
        raise HTTPException(404, "Nothing on screen yet: open a position in Athena first.")
    facts = _facts(_screen, engine)
    ctx = {**_screen, "question": question or _screen.get("question")}
    return {"context": _screen, "facts": facts, "markdown": ai.brief_markdown(ctx, facts, _level(), tools)}


class BriefReq(ScreenCtx):
    pass


@app.post("/api/ai/brief")
def ai_brief_for(body: BriefReq) -> dict:
    """Same as GET, for a position given directly (used by tools that aren't looking at the screen)."""
    ctx = body.model_dump()
    facts = _facts(ctx)
    return {"context": ctx, "facts": facts, "markdown": ai.brief_markdown(ctx, facts, _level(), tools=True)}


_profile_cache: dict[str, object] = {"key": None, "data": None}


@app.get("/api/ai/profile")
def ai_profile() -> dict:
    key = (_q("SELECT count(*) AS n FROM games")[0]["n"], _q("SELECT count(*) AS n FROM puzzle_attempts")[0]["n"],
           _q("SELECT count(*) AS n FROM reviews")[0]["n"], _q("SELECT count(*) AS n FROM puzzles")[0]["n"])
    if _profile_cache["key"] != key:
        with _db_lock:
            _profile_cache["data"] = ai.profile(_conn, settings().chesscom_username)
        _profile_cache["key"] = key
    return _profile_cache["data"]  # type: ignore[return-value]


# ---------------------------------------------------------------- frontend (built files)

_dist = settings().root / "frontend" / "dist"
if _dist.exists():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        f = _dist / path
        return FileResponse(f if path and f.is_file() and Path(f).resolve().is_relative_to(_dist) else _dist / "index.html")
