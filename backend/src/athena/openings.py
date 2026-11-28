"""Opening names (Lichess chess-openings TSVs), looked up by position so transpositions work."""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from functools import cache

import chess
import chess.pgn

from .config import settings


@dataclass(frozen=True)
class Opening:
    eco: str
    name: str
    pgn: str


@cache
def _index() -> dict[str, Opening]:
    index: dict[str, Opening] = {}
    d = settings().openings_dir
    for f in sorted(d.glob("*.tsv")):
        with f.open(newline="") as fh:
            for row in csv.DictReader(fh, delimiter="\t"):
                game = chess.pgn.read_game(io.StringIO(row["pgn"]))
                if game is None:
                    continue
                board = game.end().board()
                epd = board.epd()
                # prefer the more specific (longer) name if two lines share a position
                prev = index.get(epd)
                op = Opening(row["eco"], row["name"], row["pgn"])
                if prev is None or len(op.name) > len(prev.name):
                    index[epd] = op
    return index


def lookup(board: chess.Board) -> Opening | None:
    return _index().get(board.epd())


@dataclass(frozen=True)
class OpeningInfo:
    opening: Opening | None
    last_book_ply: int        # last ply whose position has a name (0 = none)


def identify(moves: list[chess.Move], start: chess.Board | None = None) -> OpeningInfo:
    board = start.copy() if start else chess.Board()
    best: Opening | None = None
    last = 0
    for ply, m in enumerate(moves, start=1):
        board.push(m)
        if op := lookup(board):
            best, last = op, ply
        elif ply - last > 6:
            break
    return OpeningInfo(best, last)
