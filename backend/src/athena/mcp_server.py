"""MCP server: lets Claude Code, Codex, Gemini CLI, Antigravity (any MCP client) use Athena.

It talks to the running Athena app over HTTP (127.0.0.1 only), so there is still exactly one Stockfish
process with the usual CPU limits. If the app isn't running, it is started in the background.
All tools are read-only except start_review, which runs a normal game review.
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import time
from pathlib import Path

import chess
import httpx
from mcp.server.mcpserver import MCPServer

from .ai import GUIDE

logging.getLogger("httpx").setLevel(logging.WARNING)
URL = os.environ.get("ATHENA_URL", "http://127.0.0.1:8765")

mcp = MCPServer(
    name="athena",
    title="Athena chess coach",
    instructions=(
        "Athena is the user's local chess trainer (their chess.com games, Stockfish, endgame tablebases, puzzles). "
        "Start with current_view when the user talks about 'this position / this move / this puzzle': it returns "
        "what they are looking at in the app. Use my_profile for questions about their play in general. "
        + GUIDE
    ),
)


# ---------------------------------------------------------------- talking to the app

def _ensure_running() -> None:
    try:
        httpx.get(f"{URL}/api/health", timeout=2).raise_for_status()
        return
    except httpx.HTTPError:
        pass
    exe = Path(sys.executable).parent / "athena"
    subprocess.Popen([str(exe), "serve", "--no-open"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)
    for _ in range(60):
        time.sleep(0.5)
        try:
            httpx.get(f"{URL}/api/health", timeout=2).raise_for_status()
            return
        except httpx.HTTPError:
            continue
    raise RuntimeError("Athena isn't running and couldn't be started. Run `./athena serve` in the athena folder.")


def _call(method: str, path: str, **kw) -> dict | list:
    _ensure_running()
    r = httpx.request(method, f"{URL}{path}", timeout=180, **kw)
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail", r.text)
        except ValueError:
            detail = r.text
        raise RuntimeError(f"Athena: {detail}")
    return r.json()


def _to_ucis(moves: list[str], start_fen: str | None = None) -> list[str]:
    """Accept SAN ('Nf3') or UCI ('g1f3') moves, played in order from the start position."""
    b = chess.Board(start_fen) if start_fen else chess.Board()
    out = []
    for mv in moves:
        mv = mv.strip()
        if not mv:
            continue
        try:
            m = chess.Move.from_uci(mv)
            if m not in b.legal_moves:
                raise ValueError
        except ValueError:
            try:
                m = b.parse_san(mv)
            except ValueError as ex:
                raise RuntimeError(f"'{mv}' isn't a legal move after {' '.join(out) or 'the start'}") from ex
        out.append(m.uci())
        b.push(m)
    return out


def _one_move(fen: str, move: str) -> str:
    b = chess.Board(fen)
    try:
        m = chess.Move.from_uci(move)
        if m in b.legal_moves:
            return m.uci()
    except ValueError:
        pass
    try:
        return b.parse_san(move).uci()
    except ValueError as ex:
        raise RuntimeError(f"'{move}' isn't legal in that position") from ex


# ---------------------------------------------------------------- tools

@mcp.tool()
def current_view(question: str = "") -> str:
    """What the user is looking at in Athena right now (page, position, moves, the panel's verdict), with
    Stockfish's lines and an explanation of the last move. Returns a markdown brief. If it's a puzzle or drill
    in progress, the brief says so: give hints, not the answer, unless asked."""
    data = _call("GET", "/api/ai/brief", params={"tools": "true", "question": question})
    return data["markdown"]  # type: ignore[index]


@mcp.tool()
def analyse_position(fen: str, lines: int = 3) -> dict:
    """Stockfish's best lines for a position (FEN), plus the opening name and exact tablebase results when there
    are 5 or fewer pieces. Evals are from White's point of view; 'win' is the side to move's winning chance (%)."""
    a = _call("POST", "/api/analyse", json={"fen": fen, "multipv": max(1, min(5, lines))})
    b = chess.Board(fen)
    out = {"side_to_move": a["turn"], "opening": a["opening"], "game_over": a["game_over"], "lines": [], "tablebase": a["tablebase"]}  # type: ignore[index]
    for l in a["lines"]:  # type: ignore[index]
        bb = b.copy()
        sans = []
        for u in l["uci"][:10]:
            m = chess.Move.from_uci(u)
            sans.append(bb.san(m))
            bb.push(m)
        out["lines"].append({"eval": l["eval"], "win_pct_side_to_move": l["win"], "moves": " ".join(sans)})
    return out


@mcp.tool()
def explain_move(fen: str, move: str) -> dict:
    """Why a move is good or bad: judgement, winning chances before/after, the best move, the opponent's best
    answer, and plain-language reasons (hanging pieces, forks, king safety, pawn structure...). `move` may be SAN
    (Nf3) or UCI (g1f3); `fen` is the position before the move."""
    e = _call("POST", "/api/explain", json={"fen": fen, "uci": _one_move(fen, move)})
    keep = ("san", "color", "judgement", "win_before", "win_after", "loss", "eval_before", "eval_after", "best",
            "headline", "reasons", "best_line", "refutation", "alternatives", "only_move")
    return {k: e[k] for k in keep if k in e}  # type: ignore[index]


@mcp.tool()
def position_brief(moves: list[str] | None = None, fen: str = "", question: str = "") -> str:
    """A full markdown brief (like current_view) for any position: give the moves from the start (SAN or UCI),
    or a FEN, or both (moves played from that FEN). The last move gets explained."""
    start = fen or None
    ucis = _to_ucis(moves or [], start)
    b = chess.Board(start) if start else chess.Board()
    for u in ucis:
        b.push(chess.Move.from_uci(u))
    data = _call("POST", "/api/ai/brief", json={"page": "assistant", "fen": b.fen(), "start_fen": start,
                                                "moves": ucis, "question": question or None})
    return data["markdown"]  # type: ignore[index]


@mcp.tool()
def my_profile() -> dict:
    """The user's chess at a glance: games per time control, results, current ratings, the openings they play
    (by colour, with score %), puzzle record, and mistakes by game phase in reviewed games."""
    return _call("GET", "/api/ai/profile")  # type: ignore[return-value]


@mcp.tool()
def list_games(limit: int = 20, outcome: str = "", time_class: str = "") -> list[dict]:
    """The user's recent games, newest first. Filter with outcome (win/loss/draw) and time_class
    (bullet/blitz/rapid/daily). Each has an id for game_review."""
    games = _call("GET", "/api/games", params={"limit": 600})
    out = []
    for g in games:  # type: ignore[union-attr]
        if outcome and g["outcome"] != outcome or time_class and g["time_class"] != time_class:
            continue
        you_white = g["you"] == "white"
        out.append({"id": g["id"], "date": time.strftime("%Y-%m-%d", time.localtime(g["end_time"])) if g["end_time"] else None,
                    "time_class": g["time_class"], "you": g["you"], "outcome": g["outcome"],
                    "opponent": g["black"] if you_white else g["white"],
                    "your_rating": g["white_elo"] if you_white else g["black_elo"],
                    "opponent_rating": g["black_elo"] if you_white else g["white_elo"], "reviewed": g["reviewed"]})
        if len(out) >= limit:
            break
    return out


@mcp.tool()
def game_review(game_id: str, all_moves: bool = False) -> dict:
    """A reviewed game: opening, the key moments (blunders, missed chances, only-moves found) with the reasons,
    and the winning-chance curve. If the game hasn't been reviewed yet, call start_review first.
    all_moves=True includes every move's verdict (long)."""
    g = _call("GET", f"/api/games/{game_id}")
    rv = g.get("review")  # type: ignore[union-attr]
    base = {"id": game_id, "white": g["white"], "black": g["black"], "you": g["you"], "result": g["result"],  # type: ignore[index]
            "outcome": g["outcome"], "moves": " ".join(m["san"] for m in g["moves"])}  # type: ignore[index]
    if not rv:
        return {**base, "reviewed": False, "note": "Not reviewed yet: call start_review(game_id)."}
    keep = ("label", "san", "color", "judgement", "win_before", "win_after", "best", "headline", "reasons",
            "refutation", "fen_before")
    by_ply = {m["ply"]: m for m in rv["moves"]}
    moments = [{"kind": mo["kind"], "note": mo["note"], **{k: by_ply[mo["ply"]].get(k) for k in keep}}
               for mo in rv["moments"] if mo["ply"] in by_ply]
    out = {**base, "reviewed": True, "opening": rv["opening"], "left_book_at_ply": rv["left_book_ply"],
           "key_moments": moments,
           "white_winning_chances_every_5_plies": rv["white_curve"][::5]}
    if all_moves:
        out["all_moves"] = [{k: m.get(k) for k in ("label", "san", "judgement", "win_before", "win_after", "best")}
                            for m in rv["moves"]]
    return out


@mcp.tool()
def start_review(game_id: str) -> dict:
    """Run Athena's full engine review of one game (about a minute, one at a time, low priority), then
    return it like game_review."""
    job = _call("POST", f"/api/games/{game_id}/review")
    for _ in range(300):
        if job["status"] in ("done", "error"):  # type: ignore[index]
            break
        time.sleep(2)
        job = _call("GET", f"/api/jobs/{job['id']}")  # type: ignore[index]
    if job["status"] != "done":  # type: ignore[index]
        return {"status": job["status"], "progress": f"{job['done']}/{job['total']}", "error": job.get("error")}  # type: ignore[index,union-attr]
    return game_review(game_id)


@mcp.tool()
def opening_position(color: str, moves: list[str]) -> dict:
    """The user's opening repertoire at a position: what they played here and how it scored, what masters and
    players around their rating play, engine evals per move, and insights. color = the side the user plays
    (white/black); moves from the start, SAN or UCI."""
    node = _call("POST", "/api/openings/node", json={"color": color, "moves": _to_ucis(moves)})
    keep_moves = []
    for m in node["moves"][:10]:  # type: ignore[index]
        keep_moves.append({"san": m["san"], "your_games": m["you"], "masters": m["masters"], "your_level": m["band"],
                           "engine": m["engine"], "tags": m["tags"]})
    return {"opening": node["opening"], "you_reached_this": node["reached"], "eval": node["eval"],  # type: ignore[index]
            "moves": keep_moves, "insights": node["insights"]}  # type: ignore[index]


@mcp.tool()
def endgame_tablebase(fen: str) -> dict:
    """Exact result (win/draw/loss for the side to move) of a position with 5 or fewer pieces, and the result
    after every legal move. Perfect information: no engine guesswork."""
    return _call("POST", "/api/endgames/position", json={"fen": fen})  # type: ignore[return-value]


def run() -> None:
    mcp.run("stdio")
