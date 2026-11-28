"""Endgame trainer: classic positions played against a perfect (tablebase) opponent, plus your own
endgame mistakes. Every lesson has 5 or fewer pieces, so every move is graded exactly, not estimated.
"""

from __future__ import annotations

import io
import random
import sqlite3
from dataclasses import asdict, dataclass

import chess
import chess.pgn
import chess.syzygy

from . import tablebase as tb


@dataclass(frozen=True)
class Lesson:
    id: str
    category: str
    title: str
    fen: str
    you: str          # "white" | "black": the side you play
    goal: str         # "win" | "draw"
    idea: str         # the concept, in plain words
    hold: int = 10    # draw lessons: your moves to survive


LESSONS: list[Lesson] = [
    # ---- king and pawn
    Lesson("kp-king6", "King and pawn", "King in front, on the 6th rank", "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1",
           "white", "win",
           "With your king on the 6th rank directly in front of its pawn, it's a win no matter who moves "
           "(except with a rook pawn). Keep your king ahead of the pawn, step to the side when the enemy king "
           "blocks, and push only when the pawn's next square is safe."),
    Lesson("kp-opposition", "King and pawn", "Use the opposition", "8/8/4k3/8/4K3/4P3/8/8 b - - 0 1",
           "white", "win",
           "The opposition: kings facing each other with one square between, and the OTHER side to move. Whoever "
           "has to move must give way. Here Black moves first, so you have the opposition: keep it, let the "
           "enemy king step aside, and walk your king forward before the pawn."),
    Lesson("kp-defend-kf7", "King and pawn", "Defend by taking the opposition", "8/4k3/8/4PK2/8/8/8/8 b - - 0 1",
           "black", "draw",
           "As the defender, stand in front of the pawn and take the opposition whenever the attacking king comes "
           "close. Here only one move holds: find the square that faces the white king.", hold=10),
    Lesson("kp-defend-first", "King and pawn", "Hold the draw when White moves first", "8/8/4k3/8/4K3/4P3/8/8 w - - 0 1",
           "black", "draw",
           "The same position as 'Use the opposition', but now White moves first, which hands the opposition to you. "
           "Answer each white king move by keeping the kings facing each other, or by staying in front of the pawn.",
           hold=10),
    Lesson("kp-square", "King and pawn", "The square of the pawn", "7k/8/8/p7/8/8/8/5K2 w - - 0 1",
           "white", "draw",
           "Can your king catch a passed pawn on its own? Draw a square from the pawn to its promotion rank. If your "
           "king can step inside that square on its move, it catches the pawn. Step into the square now.", hold=6),
    Lesson("kp-key-squares", "King and pawn", "Reach a key square", "8/8/8/3k4/8/3K4/3P4/8 b - - 0 1",
           "white", "win",
           "Each pawn has 'key squares' (for a pawn on its 2nd–4th rank: the three squares two ranks in front of it). "
           "If your king reaches one, the pawn queens. Black moves first here: answer with the opposition and aim "
           "for those squares instead of pushing the pawn early."),
    # ---- queen and rook
    Lesson("q-vs-pawn", "Queen and rook", "Queen against a pawn on the 7th", "7K/8/8/8/8/8/2kp4/Q7 w - - 0 1",
           "white", "win",
           "Against a centre or knight pawn on the 7th, check and pin until the enemy king has to stand in front "
           "of its own pawn. Each time it does, you gain a tempo to bring your king one step closer. Only two "
           "first moves keep the win."),
    Lesson("r-lucena", "Queen and rook", "Lucena: build a bridge", "1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1",
           "white", "win",
           "The most important rook ending. Your pawn is on the 7th and your king is stuck in front of it. Use your "
           "rook to push the enemy king one file further away, bring the rook to the 4th rank, then walk the king "
           "out: when the checks come, your rook blocks them (the 'bridge')."),
    Lesson("r-philidor", "Queen and rook", "Philidor: the 3rd-rank defence", "4k3/R7/8/4PK2/8/8/8/1r6 b - - 0 1",
           "black", "draw",
           "The key rook defence. Keep your king in front of the pawn and put your rook on your 3rd rank (here the "
           "6th), so the white king can't come forward. Once the pawn advances to that rank, swing your rook behind "
           "the white king and check from far away.", hold=12),
    # ---- basic mates
    Lesson("m-kqk", "Basic mates", "Queen mate", "8/8/8/4k3/8/8/8/3QK3 w - - 0 1", "white", "win",
           "Use the queen to shrink the enemy king's box (a knight's move away is a good distance), push it to the "
           "edge, then bring your king close and mate. Watch out for stalemate: always leave the king a square "
           "until you deliver mate."),
    Lesson("m-krk", "Basic mates", "Rook mate", "8/8/8/4k3/8/8/8/R3K3 w - - 0 1", "white", "win",
           "The rook cuts the king off along a rank or file; your king walks up to face the enemy king (opposition), "
           "then the rook checks along the edge. When the kings aren't facing, make a waiting rook move."),
    Lesson("m-kbbk", "Basic mates", "Two-bishop mate", "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1", "white", "win",
           "Two bishops side by side form a wall the king can't cross. Push it to the edge and then into a corner, "
           "with your king helping. Beware of stalemate in the corner."),
    Lesson("m-kbnk", "Basic mates", "Bishop and knight mate (advanced)", "8/8/8/4k3/8/8/8/2B1KN2 w - - 0 1",
           "white", "win",
           "The hardest basic mate: you can only mate in a corner of your bishop's colour. Drive the king to the edge, "
           "then use the 'W manoeuvre' with the knight to herd it to the right corner. It takes up to 33 moves."),
]

BY_ID = {l.id: l for l in LESSONS}


def lesson_json(l: Lesson) -> dict:
    return asdict(l)


# ---------------------------------------------------------------- tablebase play

def _dtz(board: chess.Board) -> int | None:
    try:
        return tb._tablebase().probe_dtz(board) if tb._tablebase() else None  # noqa: SLF001
    except (KeyError, chess.syzygy.MissingTableError):
        return None


def ranked_moves(board: chess.Board) -> list[tuple[chess.Move, int, int]]:
    """Every legal move with its exact result for the mover, best first: (move, wdl, dtz_after).
    Winning: fastest first. Losing: longest resistance first."""
    out = []
    for m in board.legal_moves:
        r = tb.result_after(board, m)
        if r is None:
            continue
        board.push(m)
        d = _dtz(board) if not board.is_game_over() else 0
        board.pop()
        out.append((m, r, abs(d) if d is not None else 999))
    def key(x):
        m, r, d = x
        if r > 0:
            return (-r, 0 if (board.is_capture(m) or board.piece_type_at(m.from_square) == chess.PAWN) else 1, d)
        if r < 0:
            return (-r, 0, -d)
        return (0, 0, 0)
    out.sort(key=key)
    return out


def best_reply(board: chess.Board) -> chess.Move | None:
    """The perfect defender/attacker: best result, then fastest win or longest resistance; random among equal draws."""
    rm = ranked_moves(board)
    if not rm:
        return None
    top = rm[0]
    if top[1] == 0:
        draws = [m for m, r, _ in rm if r == 0]
        return random.choice(draws)
    return top[0]


def grade(board: chess.Board, move: chess.Move) -> dict:
    """Exact verdict on `move` in a tablebase position, from the mover's point of view."""
    results = tb.move_results(board)
    best = max(results.values()) if results else None
    played = results.get(move)
    keepers = [m for m, r in results.items() if tb.simple(r) == tb.simple(best)]
    kept = played is not None and tb.simple(played) == tb.simple(best)
    rm = ranked_moves(board)
    fastest = rm[0][0] if rm else None
    return {
        "san": board.san(move), "uci": move.uci(),
        "before": tb.simple(best), "after": tb.simple(played), "kept": kept,
        "only_move": kept and len(keepers) == 1 and tb.simple(best) != "loss",
        "keepers": [board.san(m) for m in keepers][:8],
        "best_san": board.san(fastest) if fastest else None,
    }


def status(board: chess.Board, you: chess.Color, goal: str, your_moves: int, hold: int) -> str:
    """ongoing | solved | failed"""
    if board.is_checkmate():
        return "solved" if board.turn != you and goal == "win" else "failed"
    if board.is_stalemate() or board.is_insufficient_material() or board.is_repetition(3) or board.is_fifty_moves():
        return "solved" if goal == "draw" else "failed"
    # A move that throws the result away doesn't end the drill: you can take it back, or play on
    # (and the game itself then decides).
    w = tb.wdl(board)
    mine = None if w is None else (w if board.turn == you else -w)
    if goal == "win" and board.move_stack and board.move_stack[-1].promotion and board.turn != you \
            and (mine is None or mine > 0):
        return "solved"  # you promoted and it's still a win: converted
    if goal == "draw" and your_moves >= hold and mine is not None and mine >= 0:
        return "solved"
    return "ongoing"


# ---------------------------------------------------------------- your own endgame mistakes

def mistakes_in_games(conn: sqlite3.Connection, username: str, limit: int = 40) -> list[dict]:
    """Moves in your games (5 or fewer pieces) where the exact result got worse: win→draw/loss, draw→loss."""
    u = username.lower()
    out: list[dict] = []
    rows = conn.execute("SELECT id, white, black, end_time, pgn FROM games ORDER BY end_time DESC").fetchall()
    for r in rows:
        white, black = (r["white"] or "").lower(), (r["black"] or "").lower()
        if u not in (white, black):
            continue
        me = chess.WHITE if white == u else chess.BLACK
        game = chess.pgn.read_game(io.StringIO(r["pgn"]))
        if game is None:
            continue
        board = game.board()
        for mv in game.mainline_moves():
            if board.turn == me and tb.in_range(board):
                before = tb.wdl(board)
                after = tb.result_after(board, mv)
                if before is not None and after is not None and tb.simple(after) != tb.simple(before) and after < before:
                    g = grade(board, mv)
                    out.append({
                        "game_id": r["id"], "end_time": r["end_time"],
                        "opponent": r["black"] if me == chess.WHITE else r["white"],
                        "fen": board.fen(), "you": "white" if me == chess.WHITE else "black",
                        "label": f"{board.fullmove_number}{'.' if me == chess.WHITE else '...'}",
                        "played": g["san"], "from": tb.simple(before), "to": tb.simple(after), "keepers": g["keepers"],
                        "goal": "win" if before > 0 else "draw",
                    })
                    break  # one per game: the first one is the one that mattered
            board.push(mv)
        if len(out) >= limit:
            break
    return out
