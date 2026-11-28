"""Opening statistics from Lichess's explorer (masters: no login; rating bands: needs a Lichess token).

Answers are cached in SQLite forever (opening statistics barely change), so each position is fetched once.
"""

from __future__ import annotations

import json
import os
import sqlite3
import time
import tomllib

import chess
import httpx

from .config import settings

BASE = "https://explorer.lichess.ovh"
HEADERS = {"User-Agent": "athena-local-chess-tool"}

SCHEMA = """CREATE TABLE IF NOT EXISTS explorer_cache (key TEXT PRIMARY KEY, fetched INTEGER NOT NULL, data TEXT NOT NULL)"""


def lichess_token() -> str | None:
    """From $ATHENA_LICHESS_TOKEN or athena.local.toml ([lichess] token = "..."), never from git-tracked files."""
    if t := os.environ.get("ATHENA_LICHESS_TOKEN"):
        return t
    f = settings().root / "athena.local.toml"
    if f.exists():
        return tomllib.loads(f.read_text()).get("lichess", {}).get("token") or None
    return None


def _get(conn: sqlite3.Connection, key: str, url: str, params: dict, auth: bool) -> dict | None:
    conn.execute(SCHEMA)
    row = conn.execute("SELECT data FROM explorer_cache WHERE key = ?", (key,)).fetchone()
    if row:
        return json.loads(row[0])
    headers = dict(HEADERS)
    if auth:
        tok = lichess_token()
        if not tok:
            return None
        headers["Authorization"] = f"Bearer {tok}"
    try:
        r = httpx.get(url, params=params, headers=headers, timeout=10)
        if r.status_code == 429:
            return None
        r.raise_for_status()
    except httpx.HTTPError:
        return None
    data = r.json()
    conn.execute("INSERT OR REPLACE INTO explorer_cache(key, fetched, data) VALUES (?, ?, ?)",
                 (key, int(time.time()), json.dumps(data, separators=(",", ":"))))
    conn.commit()
    return data


def _moves(board: chess.Board, data: dict | None) -> list[dict]:
    """Normalise explorer moves: share of games and score for the side to move."""
    if not data:
        return []
    total = sum(m["white"] + m["draws"] + m["black"] for m in data.get("moves", [])) or 1
    out = []
    for m in data.get("moves", []):
        n = m["white"] + m["draws"] + m["black"]
        wins = m["white"] if board.turn == chess.WHITE else m["black"]
        out.append({"uci": m["uci"], "san": m["san"], "games": n, "share": round(100 * n / total, 1),
                    "score": round(100 * (wins + m["draws"] / 2) / n, 1) if n else None})
    return out


def masters(conn: sqlite3.Connection, board: chess.Board) -> list[dict]:
    data = _get(conn, f"masters:{board.epd()}", f"{BASE}/masters", {"fen": board.fen(), "moves": 12, "topGames": 0}, False)
    return _moves(board, data)


def rating_band(conn: sqlite3.Connection, board: chess.Board, ratings: str = "1000,1200") -> list[dict] | None:
    """What Lichess players in these rating buckets play (rapid + blitz). None if no token is configured."""
    if not lichess_token():
        return None
    data = _get(conn, f"lichess:{ratings}:{board.epd()}", f"{BASE}/lichess",
                {"fen": board.fen(), "ratings": ratings, "speeds": "blitz,rapid", "moves": 12, "topGames": 0,
                 "recentGames": 0}, True)
    return _moves(board, data)


def cloud_eval(conn: sqlite3.Connection, board: chess.Board, multipv: int = 3) -> list[tuple[list[str], int]] | None:
    """Lichess's shared cloud analysis (deep Stockfish evals of popular positions), no CPU used here.
    Returns [(uci_pv, cp_for_side_to_move)] or None if Lichess has no eval for this position."""
    data = _get(conn, f"cloud:{multipv}:{board.epd()}", "https://lichess.org/api/cloud-eval",
                {"fen": board.fen(), "multiPv": multipv}, False)
    if not data or "pvs" not in data:
        return None
    sign = 1 if board.turn == chess.WHITE else -1
    out = []
    for pv in data["pvs"]:
        if "mate" in pv:
            cp = (100_000 - abs(pv["mate"])) * (1 if pv["mate"] > 0 else -1)
        else:
            cp = pv.get("cp", 0)
        out.append((pv["moves"].split(), sign * cp))
    return out
