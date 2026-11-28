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
