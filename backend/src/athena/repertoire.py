"""Your repertoire, built from your own games: which positions you reach, what you play, how you score.

Positions are keyed by EPD (no move counters), so transpositions merge into one node.
"""

from __future__ import annotations

import io
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field

import chess
import chess.pgn

MAX_PLIES = 30  # openings only


@dataclass
class MoveStat:
    games: int = 0
    points: float = 0.0  # from your point of view


@dataclass
class Node:
    games: int = 0
    points: float = 0.0
    moves: dict[str, MoveStat] = field(default_factory=lambda: defaultdict(MoveStat))
    sample_games: list[str] = field(default_factory=list)  # a few game ids that reached it


class Repertoire:
    def __init__(self) -> None:
        self.nodes: dict[tuple[str, str], Node] = {}  # (color, epd) -> Node
        self.game_count = 0

    def node(self, color: str, board: chess.Board) -> Node | None:
        return self.nodes.get((color, board.epd()))


def build(conn: sqlite3.Connection, username: str) -> Repertoire:
    rep = Repertoire()
    u = username.lower()
    rows = conn.execute("SELECT id, white, black, result, pgn FROM games").fetchall()
    for r in rows:
        white, black = (r["white"] or "").lower(), (r["black"] or "").lower()
        if u not in (white, black):
            continue
        color = "white" if white == u else "black"
        res = r["result"]
        points = 0.5 if res == "1/2-1/2" else 1.0 if (res == "1-0") == (color == "white") else 0.0
        game = chess.pgn.read_game(io.StringIO(r["pgn"]))
        if game is None:
            continue
        rep.game_count += 1
        board = game.board()
        for ply, mv in enumerate(game.mainline_moves()):
            if ply >= MAX_PLIES:
                break
            key = (color, board.epd())
            n = rep.nodes.get(key)
            if n is None:
                n = rep.nodes[key] = Node()
            n.games += 1
            n.points += points
            ms = n.moves[mv.uci()]
            ms.games += 1
            ms.points += points
            if len(n.sample_games) < 5:
                n.sample_games.append(r["id"])
            board.push(mv)
    return rep


def my_openings(conn: sqlite3.Connection, username: str, min_games: int = 5) -> list[dict]:
    """The opening families you play, per colour: games, your score, and the usual moves that reach them
    (the shortest move order you most often used to get there)."""
    from collections import Counter

    from . import openings

    u = username.lower()
    stats: dict[tuple[str, str], list[float]] = defaultdict(list)
    entries: dict[tuple[str, str], Counter[tuple[str, ...]]] = defaultdict(Counter)
    for r in conn.execute("SELECT white, black, result, pgn FROM games").fetchall():
        white, black = (r["white"] or "").lower(), (r["black"] or "").lower()
        if u not in (white, black):
            continue
        color = "white" if white == u else "black"
        game = chess.pgn.read_game(io.StringIO(r["pgn"]))
        if game is None:
            continue
        moves = list(game.mainline_moves())[:MAX_PLIES]
        info = openings.identify(moves, game.board())
        if not info.opening:
            continue
        fam = info.opening.name.split(":")[0].strip()
        board = game.board()
        path: list[str] = []
        for m in moves:
            board.push(m)
            path.append(m.uci())
            op = openings.lookup(board)
            if op and op.name.split(":")[0].strip() == fam:
                break
        res = r["result"]
        stats[(color, fam)].append(0.5 if res == "1/2-1/2" else 1.0 if (res == "1-0") == (color == "white") else 0.0)
        entries[(color, fam)][tuple(path)] += 1
    out = []
    for (color, fam), s in stats.items():
        if len(s) < min_games:
            continue
        out.append({"color": color, "name": fam, "games": len(s), "score": round(100 * sum(s) / len(s)),
                    "moves": list(entries[(color, fam)].most_common(1)[0][0])})
    return sorted(out, key=lambda x: -x["games"])
