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


@cache
def _catalog() -> list[tuple[str, str, list[str]]]:
    """Every named opening once: (eco, name, UCI moves of its shortest line)."""
    best: dict[str, tuple[str, list[str]]] = {}
    for f in sorted(settings().openings_dir.glob("*.tsv")):
        with f.open(newline="") as fh:
            for row in csv.DictReader(fh, delimiter="\t"):
                game = chess.pgn.read_game(io.StringIO(row["pgn"]))
                if game is None:
                    continue
                ucis = [m.uci() for m in game.mainline_moves()]
                if row["name"] not in best or len(ucis) < len(best[row["name"]][1]):
                    best[row["name"]] = (row["eco"], ucis)
    return [(eco, name, ucis) for name, (eco, ucis) in best.items()]


def _side(name: str) -> str:
    """Who 'plays' a named opening: the most specific part with a telling word decides."""
    parts = [p.strip() for p in name.replace(":", ",").split(",")]
    for part in reversed(parts):
        if any(k in part for k in ("Defense", "Defence", "Countergambit")):
            return "black"
        if any(k in part for k in ("Attack", "System", "Opening", "Gambit", "Game")):
            return "white"
    return "white"


def search(q: str, limit: int = 30) -> list[dict]:
    """Openings whose name contains every word of `q`: main lines of popular openings first."""
    words = [w for w in q.lower().replace("'", "").split() if w]
    if not words:
        return []
    cat = _catalog()
    fam_size: dict[str, int] = {}
    for _, name, _ in cat:
        fam = name.split(":")[0]
        fam_size[fam] = fam_size.get(fam, 0) + 1
    hits = [(eco, name, ucis) for eco, name, ucis in cat if all(w in name.lower().replace("'", "") for w in words)]
    hits.sort(key=lambda h: (h[1].count(",") + h[1].count(":"), -fam_size[h[1].split(":")[0]], len(h[2])))
    return [{"eco": eco, "name": name, "moves": ucis, "color": _side(name)} for eco, name, ucis in hits[:limit]]
