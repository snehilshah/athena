"""What Athena hands to an AI assistant (MCP tools, "Copy for AI"): verified facts only.

Engine lines, tablebase results and the explainer's reasons are computed by Athena; the AI's job is to put them
into words and answer follow-up questions, never to invent variations. Everything here is plain data or markdown.
"""

from __future__ import annotations

import io
import json
import sqlite3
from collections import Counter, defaultdict

import chess
import chess.pgn

from . import openings, tactics

def guide(level: str = "a beginner", tools: bool = True) -> str:
    check = ("check it with Athena's tools (analyse_position / explain_move) first" if tools
             else "ask me to check it in Athena instead of guessing")
    return ("Facts from Athena are engine-verified (Stockfish at a fixed node budget; Syzygy tablebases for 5 pieces "
            f"or fewer, which are exact). Treat them as ground truth. Explain in plain words for {level}: ideas, "
            "threats and plans rather than long variations. Don't invent moves or evaluations; if a claim needs a "
            f"line that isn't in the facts, {check}. Evaluations: + is good for White; winning chances are for the "
            "side named.")


GUIDE = guide()
SPOILER = ("The user is solving this as an exercise (puzzle or drill). Give hints that point at the idea (which "
           "piece, which weakness, what to look for) but don't name the answer unless they ask for it.")


def san_line(start_fen: str | None, ucis: list[str]) -> tuple[str, str | None, str | None]:
    """'1. e4 c6 2. d4' for the moves, plus the FEN before and after the last move (None if no moves)."""
    b = chess.Board(start_fen) if start_fen else chess.Board()
    parts: list[str] = []
    before = None
    for i, u in enumerate(ucis):
        m = chess.Move.from_uci(u)
        if m not in b.legal_moves:
            break
        if b.turn == chess.WHITE:
            parts.append(f"{b.fullmove_number}.")
        elif i == 0:
            parts.append(f"{b.fullmove_number}...")
        parts.append(b.san(m))
        before = b.fen()
        b.push(m)
    return " ".join(parts), before, (b.fen() if before else None)


def brief_markdown(ctx: dict, facts: dict, level: str = "a beginner", tools: bool = False) -> str:
    """The current screen as a self-contained prompt for any AI chat."""
    out = [f"# Chess position from Athena ({ctx.get('page', '?')}{': ' + ctx['title'] if ctx.get('title') else ''})", ""]
    b = chess.Board(facts["fen"])
    out.append(f"- **FEN:** `{facts['fen']}`")
    out.append(f"- **To move:** {'White' if b.turn else 'Black'}" + (f" · I play **{ctx['you']}**" if ctx.get("you") else ""))
    if facts.get("opening"):
        out.append(f"- **Opening:** {facts['opening']}")
    if facts.get("moves"):
        out.append(f"- **Moves so far:** {facts['moves']}")
    out.append(f"- **Board:** https://lichess.org/analysis/{facts['fen'].replace(' ', '_')}")
    if facts.get("game_over"):
        out.append(f"- **Game over:** {facts['game_over']}")

    lm = facts.get("last_move")
    if lm:
        out += ["", f"## The last move: {lm['san']} ({lm['color']})",
                f"- Verdict: **{lm['judgement']}**: {lm['color']}'s winning chances {lm['win_before']:.0f}% → {lm['win_after']:.0f}%"
                + (f"; best was **{lm['best']}**" if lm.get("best") and not ctx.get("spoiler_free") else "")]
        if lm.get("headline"):
            out.append(f"- {lm['headline']}")
        reasons = lm.get("punish_reasons") if ctx.get("spoiler_free") else lm.get("reasons")
        out += [f"- {r}" for r in reasons or []]
        if lm.get("refutation"):
            out.append(f"- Best answer to it: {lm['refutation']}")

    if facts.get("tablebase"):
        tb = facts["tablebase"]
        side = "White" if b.turn else "Black"
        verdict = {"win": f"**{side} wins**", "loss": f"**{side} loses**", "draw": "it's a **draw**"}[tb["result"]]
        out += ["", "## Tablebase (exact)", f"- With perfect play {verdict} ({side} to move)."]
        if not ctx.get("spoiler_free"):
            for r in ("win", "draw", "loss"):
                ms = [m["san"] for m in tb["moves"] if m["result"] == r]
                if ms:
                    out.append(f"- Moves that {r}: {', '.join(ms)}")
    if facts.get("lines") and not ctx.get("spoiler_free"):
        out += ["", "## Engine's top lines (White's point of view)"]
        out += [f"- `{l['eval']}` {l['line']}" for l in facts["lines"]]
    elif facts.get("lines"):
        out += ["", f"## Engine evaluation: `{facts['lines'][0]['eval']}` (White's point of view; lines hidden: exercise)"]
    if ctx.get("notes"):
        out += ["", "## What Athena's panel says right now"] + [f"- {n}" for n in ctx["notes"]]
    out += ["", "## How to help me", guide(level, tools)]
    if ctx.get("spoiler_free"):
        out.append(SPOILER)
    out.append(ctx.get("question") or "Explain what's going on in this position and what I should learn from it.")
    return "\n".join(out)


def profile(conn: sqlite3.Connection, username: str) -> dict:
    """Your chess at a glance: ratings, results, openings with scores, puzzle record, reviewed-game errors."""
    u = username.lower()
    by_class: Counter[str] = Counter()
    results: Counter[str] = Counter()
    latest_elo: dict[str, int] = {}
    ops: dict[tuple[str, str], list[float]] = defaultdict(list)
    recent: list[str] = []
    rows = conn.execute("SELECT white, black, white_elo, black_elo, result, time_class, pgn FROM games "
                        "ORDER BY end_time DESC").fetchall()
    for r in rows:
        white, black = (r["white"] or "").lower(), (r["black"] or "").lower()
        if u not in (white, black):
            continue
        me_white = white == u
        tc = r["time_class"] or "other"
        by_class[tc] += 1
        if tc not in latest_elo and (elo := r["white_elo"] if me_white else r["black_elo"]):
            latest_elo[tc] = elo
        score = 0.5 if r["result"] == "1/2-1/2" else 1.0 if (r["result"] == "1-0") == me_white else 0.0
        word = {1.0: "win", 0.5: "draw", 0.0: "loss"}[score]
        results[word] += 1
        if len(recent) < 20:
            recent.append(word[0].upper())
        game = chess.pgn.read_game(io.StringIO(r["pgn"]))
        if game is None:
            continue
        info = openings.identify(list(game.mainline_moves())[:30], game.board())
        if fam := tactics.family(info.opening.name if info.opening else None):
            ops[("white" if me_white else "black", fam)].append(score)
    opening_rows = sorted(({"color": c, "opening": f, "games": len(s), "score_pct": round(100 * sum(s) / len(s))}
                           for (c, f), s in ops.items() if len(s) >= 5), key=lambda x: -x["games"])

    tactics.connect_schema(conn)
    tov = tactics.overview(conn)
    kinds = dict(conn.execute("SELECT kind, count(*) FROM puzzles WHERE source = 'mine' GROUP BY kind").fetchall())

    # errors in reviewed games, by phase
    phase_err: Counter[str] = Counter()
    reviewed = 0
    for (data,) in conn.execute("SELECT data FROM reviews").fetchall():
        rv = json.loads(data)
        reviewed += 1
        mine = rv.get("user_color")
        for m in rv["moves"]:
            if (mine is None or m["color"] == mine) and m["judgement"] in ("mistake", "blunder"):
                phase_err[m["phase"]] += 1
    return {
        "games": dict(by_class), "results": dict(results), "last_20": "".join(recent),
        "current_ratings": latest_elo, "openings": opening_rows,
        "puzzles": {"rating": round(tov["rating"]["rating"]), "tried": tov["attempted"], "solved": tov["solved"],
                    "to_retry": tov["to_retry"], "from_your_games": tov["mine"],
                    "your_game_puzzles_by_kind": kinds, "games_scanned": tov["scan"]["scanned"]},
        "reviewed_games": reviewed, "errors_in_reviewed_games_by_phase": dict(phase_err),
    }
