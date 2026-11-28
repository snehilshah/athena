"""Small SQLite store: imported games and an engine-evaluation cache.

SSD-friendly: one file, WAL journal, synchronous=NORMAL, writes batched per command.
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id          TEXT PRIMARY KEY,        -- e.g. chesscom:123456789
    source      TEXT NOT NULL,
    url         TEXT,
    white       TEXT, black TEXT,
    white_elo   INTEGER, black_elo INTEGER,
    result      TEXT,
    time_class  TEXT,
    end_time    INTEGER,                 -- unix seconds
    pgn         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS games_end_time ON games(end_time DESC);

CREATE TABLE IF NOT EXISTS archives (   -- chess.com monthly archives already fetched
    url        TEXT PRIMARY KEY,
    complete   INTEGER NOT NULL          -- 1 once the month is over (never refetch)
);

CREATE TABLE IF NOT EXISTS reviews (    -- finished reviews, so a game re-opens instantly
    game_id  TEXT PRIMARY KEY,
    created  INTEGER NOT NULL,
    data     TEXT NOT NULL               -- JSON (GameReview.to_dict)
);

CREATE TABLE IF NOT EXISTS evals (
    epd     TEXT PRIMARY KEY,            -- position without move counters
    nodes   INTEGER NOT NULL,          -- engine work budget used
    multipv INTEGER NOT NULL,
    lines   TEXT NOT NULL                -- JSON list of {uci_pv: [...], cp: int}
);
"""


def connect(path: Path | None = None) -> sqlite3.Connection:
    path = path or settings().db_path
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.executescript(SCHEMA)
    return conn


@contextmanager
def session(path: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = connect(path)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def get_eval(conn: sqlite3.Connection, epd: str, nodes: int, multipv: int) -> list[dict] | None:
    row = conn.execute("SELECT nodes, multipv, lines FROM evals WHERE epd = ?", (epd,)).fetchone()
    if row and row["nodes"] >= nodes and row["multipv"] >= multipv:
        return json.loads(row["lines"])[:multipv]
    return None


def put_eval(conn: sqlite3.Connection, epd: str, nodes: int, multipv: int, lines: list[dict]) -> None:
    conn.execute(
        """INSERT INTO evals(epd, nodes, multipv, lines) VALUES (?, ?, ?, ?)
           ON CONFLICT(epd) DO UPDATE SET nodes=excluded.nodes, multipv=excluded.multipv, lines=excluded.lines
           WHERE excluded.nodes >= evals.nodes AND excluded.multipv >= evals.multipv""",
        (epd, nodes, multipv, json.dumps(lines, separators=(",", ":"))),
    )
