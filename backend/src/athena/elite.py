"""Lichess Elite games (strong online players), as an offline opening explorer.

The monthly zips in data/elite stay zipped: `athena elite` reads them once as a stream and counts, for every
position in the first moves of each game, which moves were played and how those games ended. The counts go
into data/elite.db (one small table, written once), keyed by the position's Polyglot hash so move orders that
transpose land in the same place.
"""

from __future__ import annotations

import io
import sqlite3
import time
import zipfile
from collections.abc import Callable, Iterator
from pathlib import Path

import chess
import chess.polyglot

from .config import settings

PLIES = 24          # first 12 moves of each game
MIN_GAMES = 3       # a position-move seen in fewer games isn't kept
PRUNE_EVERY = 100_000  # games; drops one-off entries along the way so memory stays small
BITS = 22           # per counter in the packed (white, draws, black) int

SCHEMA = """CREATE TABLE IF NOT EXISTS elite (
    key   INTEGER NOT NULL,   -- Polyglot hash of the position (signed 64-bit)
    move  INTEGER NOT NULL,   -- from + 64*to + 4096*promotion
    white INTEGER NOT NULL, draws INTEGER NOT NULL, black INTEGER NOT NULL,
    PRIMARY KEY (key, move)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS elite_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);"""


def db_path() -> Path:
    return settings().data_dir / "elite.db"


def _signed(z: int) -> int:
    return z - (1 << 64) if z >= 1 << 63 else z


def _enc(m: chess.Move) -> int:
    return m.from_square + 64 * m.to_square + 4096 * (m.promotion or 0)


def _dec(v: int) -> chess.Move:
    return chess.Move(v % 64, (v // 64) % 64, (v // 4096) or None)


def _games(zpath: Path) -> Iterator[tuple[str, list[str]]]:
    """(result, first SAN moves) for each game in a zipped PGN, without unpacking it to disk."""
    with zipfile.ZipFile(zpath) as zf:
        name = next(n for n in zf.namelist() if n.endswith(".pgn"))
        with zf.open(name) as raw:
            text = io.TextIOWrapper(raw, encoding="utf-8", errors="replace")
            result, setup, moves, in_moves = "*", False, [], False
            for line in text:
                if line.startswith("["):
                    if in_moves:  # a new game without a blank line between
                        if not setup:
                            yield result, moves
                        result, setup, moves, in_moves = "*", False, [], False
                    if line.startswith("[Result "):
                        result = line[9:-3]
                    elif line.startswith("[SetUp ") or line.startswith("[FEN "):
                        setup = True
                elif line.strip():
                    in_moves = True
                    if len(moves) < PLIES:
                        for tok in line.split():
                            if tok[0].isdigit():  # move numbers ("12." / "12...") and the result
                                continue
                            moves.append(tok)
                            if len(moves) >= PLIES:
                                break
                elif in_moves:
                    if not setup:
                        yield result, moves
                    result, setup, moves, in_moves = "*", False, [], False
            if in_moves and not setup:
                yield result, moves


def build(progress: Callable[[str], None] = print) -> dict:
    """Count moves per position over every month in data/elite; writes data/elite.db. Returns a summary."""
    zips = sorted(settings().elite_dir.glob("*.zip"))
    if not zips:
        raise FileNotFoundError(f"no Lichess Elite zips in {settings().elite_dir}")
    inc = {"1-0": 1, "1/2-1/2": 1 << BITS, "0-1": 1 << (2 * BITS)}
    counts: dict[int, int] = {}
    hasher = chess.polyglot.zobrist_hash
    n = 0
    t0 = time.time()
    for zp in zips:
        for result, sans in _games(zp):
            add = inc.get(result)
            if add is None:
                continue
            board = chess.Board()
            try:
                for san in sans:
                    m = board.parse_san(san)
                    k = (hasher(board) << 15) | _enc(m)
                    counts[k] = counts.get(k, 0) + add
                    board.push(m)
            except ValueError:
                pass  # keep what was counted before an unreadable move
            n += 1
            if n % PRUNE_EVERY == 0:
                mask = (1 << BITS) - 1
                for k in [k for k, v in counts.items() if (v & mask) + ((v >> BITS) & mask) + (v >> 2 * BITS) <= 1]:
                    del counts[k]
                progress(f"{n:,} games · {len(counts):,} entries · {time.time() - t0:.0f}s")
    mask = (1 << BITS) - 1
    rows = []
    for k, v in counts.items():
        w, d, b = v & mask, (v >> BITS) & mask, v >> 2 * BITS
        if w + d + b >= MIN_GAMES:
            rows.append((_signed(k >> 15), k & 0x7FFF, w, d, b))
    counts.clear()
    tmp = db_path().with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    conn = sqlite3.connect(tmp)
    conn.executescript(SCHEMA)
    conn.executemany("INSERT INTO elite VALUES (?, ?, ?, ?, ?)", sorted(rows))
    meta = {"games": str(n), "months": ",".join(z.stem.removeprefix("lichess_elite_") for z in zips),
            "plies": str(PLIES), "built": str(int(time.time()))}
    conn.executemany("INSERT INTO elite_meta VALUES (?, ?)", meta.items())
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    tmp.replace(db_path())
    return {"games": n, "rows": len(rows), "seconds": round(time.time() - t0), "months": meta["months"]}


_CONN: dict[float, sqlite3.Connection] = {}


def _conn() -> sqlite3.Connection | None:
    """Read-only connection; reopened if the index file is rebuilt (or appears) while the app runs."""
    p = db_path()
    try:
        mtime = p.stat().st_mtime
    except FileNotFoundError:
        return None
    if mtime not in _CONN:
        for old in _CONN.values():
            old.close()
        _CONN.clear()
        _CONN[mtime] = sqlite3.connect(f"file:{p}?mode=ro", uri=True, check_same_thread=False)
    return _CONN[mtime]


def available() -> bool:
    return _conn() is not None


def info() -> dict | None:
    c = _conn()
    return dict(c.execute("SELECT k, v FROM elite_meta").fetchall()) if c else None


def moves(board: chess.Board) -> list[dict]:
    """Moves strong players chose here: share of games and score for the side to move. Empty if unknown."""
    c = _conn()
    if c is None:
        return []
    rows = c.execute("SELECT move, white, draws, black FROM elite WHERE key = ?",
                     (_signed(chess.polyglot.zobrist_hash(board)),)).fetchall()
    total = sum(w + d + b for _, w, d, b in rows) or 1
    out = []
    for mv, w, d, b in rows:
        m = _dec(mv)
        if not board.is_legal(m):
            continue  # hash collision (practically never)
        n = w + d + b
        wins = w if board.turn == chess.WHITE else b
        out.append({"uci": m.uci(), "san": board.san(m), "games": n, "share": round(100 * n / total, 1),
                    "score": round(100 * (wins + d / 2) / n, 1)})
    out.sort(key=lambda r: -r["games"])
    return out


def main_line(board: chess.Board, plies: int = 10, min_games: int = 20) -> list[chess.Move]:
    """The way strong players most often carry on from here (stops when the games thin out)."""
    b = board.copy()
    line: list[chess.Move] = []
    for _ in range(plies):
        ms = moves(b)
        if not ms or ms[0]["games"] < min_games:
            break
        m = chess.Move.from_uci(ms[0]["uci"])
        line.append(m)
        b.push(m)
    return line
