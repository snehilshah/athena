"""Import games from chess.com's free public API (no login needed)."""

from __future__ import annotations

import sqlite3
import time
from datetime import datetime, timezone

import httpx

API = "https://api.chess.com/pub/player/{user}/games/archives"
HEADERS = {"User-Agent": "athena-local-chess-tool"}


def _get(client: httpx.Client, url: str) -> dict:
    for attempt in range(3):
        r = client.get(url)
        if r.status_code == 429:  # rate limited: back off
            time.sleep(2 * (attempt + 1))
            continue
        r.raise_for_status()
        return r.json()
    r.raise_for_status()
    return {}


def _month_is_over(archive_url: str) -> bool:
    y, m = (int(x) for x in archive_url.rstrip("/").split("/")[-2:])
    now = datetime.now(timezone.utc)
    return (y, m) < (now.year, now.month)


def sync(conn: sqlite3.Connection, user: str, max_months: int = 3) -> int:
    """Fetch the most recent `max_months` monthly archives (finished months are fetched once). Returns new games."""
    added = 0
    with httpx.Client(headers=HEADERS, timeout=30) as client:
        archives = _get(client, API.format(user=user.lower())).get("archives", [])
        for url in reversed(archives[-max_months:]):
            row = conn.execute("SELECT complete FROM archives WHERE url = ?", (url,)).fetchone()
            if row and row["complete"]:
                continue
            for g in _get(client, url).get("games", []):
                if g.get("rules") != "chess" or not g.get("pgn"):
                    continue
                gid = "chesscom:" + g["url"].rstrip("/").split("/")[-1]
                cur = conn.execute(
                    """INSERT OR IGNORE INTO games(id, source, url, white, black, white_elo, black_elo, result,
                                                    time_class, end_time, pgn)
                       VALUES (?, 'chesscom', ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (gid, g["url"], g["white"]["username"], g["black"]["username"], g["white"].get("rating"),
                     g["black"].get("rating"), _result(g), g.get("time_class"), g.get("end_time"), g["pgn"]),
                )
                added += cur.rowcount
            conn.execute("INSERT OR REPLACE INTO archives(url, complete) VALUES (?, ?)", (url, int(_month_is_over(url))))
    return added


def _result(g: dict) -> str:
    w, b = g["white"].get("result"), g["black"].get("result")
    if w == "win":
        return "1-0"
    if b == "win":
        return "0-1"
    return "1/2-1/2"
