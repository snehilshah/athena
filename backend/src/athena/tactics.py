"""Tactics trainer: puzzles from your own games, plus Lichess puzzles from the openings you play.

Every puzzle has the same shape (the Lichess one): a FEN, and UCI moves where moves[0] is the opponent's
move that sets the puzzle up; after it, the solver's moves and the opponent's replies alternate.

Lichess puzzles come from the local puzzle database (data/puzzles/lichess_db_puzzle.csv.zst), streamed
once through zstd and filtered down to a few thousand rows, so nothing big is written to disk.
Puzzles from your games come from a cheap engine scan: a shallow pass over every position finds candidate
mistakes, and only those get a full-strength check that the best move is clearly the only good one.
"""

from __future__ import annotations

import csv
import io
import json
import re
import shutil
import sqlite3
import subprocess
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Callable, Iterable, Protocol

import chess
import chess.pgn

from . import openings
from .config import settings
from .engine import Line

SCHEMA = """
CREATE TABLE IF NOT EXISTS puzzles (
    id       TEXT PRIMARY KEY,     -- lichess:<PuzzleId> | mine:<game_id>:<ply>
    source   TEXT NOT NULL,        -- lichess | mine
    fen      TEXT NOT NULL,        -- before moves[0]
    moves    TEXT NOT NULL,        -- UCI, space separated; moves[0] is the opponent's setup move
    color    TEXT NOT NULL,        -- the solver: white | black
    rating   INTEGER,              -- Lichess puzzle rating (NULL for your own)
    themes   TEXT NOT NULL DEFAULT '',
    opening  TEXT,                 -- opening family, e.g. "Caro-Kann Defense"
    kind     TEXT,                 -- mine: punish | defend
    note     TEXT,                 -- mine: what happened in the game
    line     TEXT,                 -- mine: engine follow-up after the solution (UCI)
    game_id  TEXT, ply INTEGER, url TEXT
);
CREATE INDEX IF NOT EXISTS puzzles_source ON puzzles(source, rating);
CREATE TABLE IF NOT EXISTS puzzle_attempts (
    puzzle_id TEXT NOT NULL, ts INTEGER NOT NULL, solved INTEGER NOT NULL, first INTEGER NOT NULL,
    PRIMARY KEY (puzzle_id, ts)
);
CREATE TABLE IF NOT EXISTS puzzle_scan (game_id TEXT PRIMARY KEY, found INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

THEMES = ["mateIn1", "mateIn2", "hangingPiece", "fork", "pin", "skewer", "discoveredAttack", "backRankMate",
          "trappedPiece", "doubleCheck", "attraction", "deflection", "defensiveMove", "promotion", "mateIn3"]
THEME_NAMES = {
    "mateIn1": "Mate in 1", "mateIn2": "Mate in 2", "mateIn3": "Mate in 3", "hangingPiece": "Hanging piece",
    "fork": "Fork", "pin": "Pin", "skewer": "Skewer", "discoveredAttack": "Discovered attack",
    "backRankMate": "Back-rank mate", "trappedPiece": "Trapped piece", "doubleCheck": "Double check",
    "attraction": "Attraction", "deflection": "Deflection", "defensiveMove": "Defensive move",
    "promotion": "Promotion", "advantage": "Advantage", "crushing": "Crushing", "endgame": "Endgame",
    "middlegame": "Middlegame", "opening": "Opening", "short": "2 moves", "long": "3 moves", "veryLong": "4+ moves",
    "oneMove": "1 move", "mate": "Checkmate", "sacrifice": "Sacrifice", "kingsideAttack": "Kingside attack",
    "queensideAttack": "Queenside attack", "exposedKing": "Exposed king", "intermezzo": "In-between move",
    "quietMove": "Quiet move", "xRayAttack": "X-ray", "zugzwang": "Zugzwang", "clearance": "Clearance",
    "interference": "Interference", "capturingDefender": "Capture the defender", "smotheredMate": "Smothered mate",
    "anastasiaMate": "Anastasia's mate", "arabianMate": "Arabian mate", "bodenMate": "Boden's mate",
    "doubleBishopMate": "Two-bishop mate", "dovetailMate": "Dovetail mate", "hookMate": "Hook mate",
    "enPassant": "En passant", "castling": "Castling", "underPromotion": "Underpromotion", "equality": "Equality",
    "master": "Master game", "masterVsMaster": "Masters", "superGM": "Super GM", "pawnEndgame": "Pawn endgame",
    "rookEndgame": "Rook endgame", "bishopEndgame": "Bishop endgame", "knightEndgame": "Knight endgame",
    "queenEndgame": "Queen endgame", "queenRookEndgame": "Queen & rook endgame", "advancedPawn": "Advanced pawn",
    "attackingF2F7": "Attack on f2/f7", "killBoxMate": "Kill-box mate", "vukovicMate": "Vukovic mate",
    "operaMate": "Opera mate", "pillsburysMate": "Pillsbury's mate", "triangleMate": "Triangle mate",
    "balestraMate": "Balestra mate", "blindSwineMate": "Blind swine mate", "cornerMate": "Corner mate",
    "epauletteMate": "Epaulette mate", "morphysMate": "Morphy's mate", "swallowstailMate": "Swallow's tail mate",
    "mateIn4": "Mate in 4", "mateIn5": "Mate in 5+", "long_mate": "Long mate",
}

RATING_MIN, RATING_MAX, BAND = 400, 1800, 100
PER_OPENING_BAND = 40    # Lichess puzzles kept per (your opening, colour, rating band)
PER_THEME_BAND = 25      # ... per (theme, rating band), any opening
START_RATING = 800.0


def connect_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def family(name: str | None) -> str | None:
    return name.split(":")[0].strip() if name else None


# ---------------------------------------------------------------- your openings

def my_openings(conn: sqlite3.Connection, username: str, min_games: int = 5) -> list[tuple[str, str, int]]:
    """(colour, opening family, games) for the openings you play, most played first."""
    u = username.lower()
    cnt: Counter[tuple[str, str]] = Counter()
    for r in conn.execute("SELECT white, black, pgn FROM games"):
        white, black = (r["white"] or "").lower(), (r["black"] or "").lower()
        if u not in (white, black):
            continue
        game = chess.pgn.read_game(io.StringIO(r["pgn"]))
        if game is None:
            continue
        info = openings.identify(list(game.mainline_moves())[:30], game.board())
        if fam := family(info.opening.name if info.opening else None):
            cnt[("white" if white == u else "black", fam)] += 1
    return [(c, f, n) for (c, f), n in cnt.most_common() if n >= min_games]


# ---------------------------------------------------------------- Lichess import

@dataclass
class ImportResult:
    scanned: int = 0
    kept: int = 0
    by_opening: dict[str, int] = field(default_factory=dict)
    by_theme: dict[str, int] = field(default_factory=dict)


def _rows(path) -> Iterable[dict]:
    zstd = shutil.which("zstdcat") or shutil.which("zstd")
    if not zstd:
        raise RuntimeError("zstd is not installed (brew install zstd)")
    cmd = [zstd, "-dc", str(path)] if zstd.endswith("zstd") else [zstd, str(path)]
    if shutil.which("nice"):
        cmd = ["nice", "-n", str(settings().nice), *cmd]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True, bufsize=1 << 20)
    try:
        assert proc.stdout is not None
        yield from csv.DictReader(proc.stdout)
    finally:
        proc.kill()
        proc.wait()


def import_lichess(conn: sqlite3.Connection, username: str,
                   progress: Callable[[int], None] | None = None) -> ImportResult:
    """Keep well-tested beginner-to-intermediate puzzles: from your openings (as your colour) and by theme."""
    connect_schema(conn)
    mine = my_openings(conn, username)
    wanted = {(c, _norm(f)): f for c, f, _ in mine}
    open_count: dict[tuple[str, str, int], int] = defaultdict(int)
    theme_count: dict[tuple[str, int], int] = defaultdict(int)
    res = ImportResult()
    rows: list[tuple] = []
    n_open_buckets = len(wanted) * ((RATING_MAX - RATING_MIN) // BAND)
    n_theme_buckets = len(THEMES) * ((RATING_MAX - RATING_MIN) // BAND)

    for r in _rows(settings().puzzles_file):
        res.scanned += 1
        if progress and res.scanned % 50_000 == 0:
            progress(res.scanned)
        try:
            rating, rd, pop, plays = int(r["Rating"]), int(r["RatingDeviation"]), int(r["Popularity"]), int(r["NbPlays"])
        except (ValueError, KeyError):
            continue
        if not (RATING_MIN <= rating < RATING_MAX) or rd > 90 or pop < 80 or plays < 300:
            continue
        band = (rating - RATING_MIN) // BAND
        color = "black" if " w " in r["FEN"] else "white"   # FEN side to move plays the setup move
        themes = r["Themes"].split()
        tags = r.get("OpeningTags") or ""
        fam_tag = tags.split()[0] if tags else ""
        fam = wanted.get((color, _norm(fam_tag.replace("_", " ")))) if fam_tag else None
        keep_as = None
        if fam and open_count[(color, fam, band)] < PER_OPENING_BAND:
            open_count[(color, fam, band)] += 1
            keep_as = "opening"
            res.by_opening[f"{fam} ({color})"] = res.by_opening.get(f"{fam} ({color})", 0) + 1
        else:
            for t in THEMES:
                if t in themes and theme_count[(t, band)] < PER_THEME_BAND:
                    theme_count[(t, band)] += 1
                    keep_as = "theme"
                    res.by_theme[t] = res.by_theme.get(t, 0) + 1
                    break
        if keep_as:
            op_name = None
            if tags:
                op_name = fam or fam_tag.replace("_", " ")
            rows.append((f"lichess:{r['PuzzleId']}", "lichess", r["FEN"], r["Moves"], color, rating, r["Themes"],
                         op_name, r["GameUrl"]))
        if res.scanned % 20_000:
            continue
        full_open = sum(1 for v in open_count.values() if v >= PER_OPENING_BAND)
        full_theme = sum(1 for v in theme_count.values() if v >= PER_THEME_BAND)
        if full_open >= n_open_buckets and full_theme >= n_theme_buckets:
            break

    conn.execute("DELETE FROM puzzles WHERE source = 'lichess'")
    conn.executemany("""INSERT OR REPLACE INTO puzzles(id, source, fen, moves, color, rating, themes, opening, url)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", rows)
    conn.execute("INSERT OR REPLACE INTO kv(key, value) VALUES ('lichess_import', ?)",
                 (json.dumps({"ts": int(time.time()), "openings": [f"{f} ({c})" for c, f, _ in mine]}),))
    conn.commit()
    res.kept = len(rows)
    return res


# ---------------------------------------------------------------- puzzles from your games

class Analyser(Protocol):
    def analyse(self, board: chess.Board, nodes: int | None = None, multipv: int | None = None,
                cache: bool = True) -> list[Line]: ...


SHALLOW = 40_000          # nodes per position in the first pass (~15 ms): enough to see 1-3 move tactics
CANDIDATE_LOSS = 18.0     # winning chances your move must lose (shallow) to be checked properly
MIN_LOSS = 15.0           # ... and at full strength to become a puzzle
UNIQUE_GAP = 12.0         # the best move must be this much better than the 2nd best
MIN_BEST_WIN = 45.0       # skip "every move loses anyway" positions
MAX_PER_GAME = 3


def _win(cp: int) -> float:
    from .winprob import win_percent_from_cp
    return win_percent_from_cp(cp)


def _mover_win(lines: list[Line], board: chess.Board) -> float:
    if board.is_checkmate():
        return 0.0
    if board.is_game_over():
        return 50.0
    return lines[0].win if lines else 50.0


def scan_game(engine: Analyser, game_row: dict, username: str) -> list[tuple]:
    """Puzzle rows for one game: your mistakes where one clearly best move existed."""
    u = username.lower()
    white, black = (game_row["white"] or "").lower(), (game_row["black"] or "").lower()
    if u not in (white, black):
        return []
    me = chess.WHITE if white == u else chess.BLACK
    game = chess.pgn.read_game(io.StringIO(game_row["pgn"]))
    if game is None:
        return []
    moves = list(game.mainline_moves())
    boards = [game.board()]
    for m in moves:
        b = boards[-1].copy(stack=False)
        b.push(m)
        boards.append(b)
    # pass 1: shallow eval of every position, from the side to move
    win = [_mover_win(engine.analyse(b, nodes=SHALLOW, multipv=1, cache=False) if not b.is_game_over() else [], b)
           for b in boards]

    cands = []
    for i, m in enumerate(moves):
        if boards[i].turn != me or i == 0 or i < 8:     # skip the first moves (book)
            continue
        loss = win[i] - (100 - win[i + 1])
        if loss >= CANDIDATE_LOSS and win[i] >= MIN_BEST_WIN:
            cands.append((loss, i))
    cands.sort(reverse=True)

    out = []
    info = openings.identify(moves[:30], game.board())
    op_family = family(info.opening.name if info.opening else None)
    opp_name = game_row["black"] if me == chess.WHITE else game_row["white"]
    for _, i in cands[:MAX_PER_GAME + 2]:
        before = boards[i]
        lines = engine.analyse(before, multipv=2)
        if not lines:
            continue
        best = lines[0]
        played = moves[i]
        if best.move == played:
            continue
        after = before.copy(stack=False)
        after.push(played)
        after_lines = engine.analyse(after, multipv=1) if not after.is_game_over() else []
        w_after = 100 - _mover_win(after_lines, after)
        loss = best.win - w_after
        gap = best.win - lines[1].win if len(lines) > 1 else 100.0
        if loss < MIN_LOSS or gap < UNIQUE_GAP or best.win < MIN_BEST_WIN:
            continue
        prev_board = boards[i - 1]
        # did the opponent just blunder? Their best before their move vs what they're left with (full strength)
        prev_lines = engine.analyse(prev_board, multipv=1)
        punish = bool(prev_lines) and prev_lines[0].win - (100 - best.win) >= 20
        san_prev = (f"{prev_board.fullmove_number}{'.' if prev_board.turn == chess.WHITE else '...'}"
                    + prev_board.san(moves[i - 1]))
        san_played = before.san(played)
        san_best = before.san(best.move)
        label = f"{before.fullmove_number}{'.' if me == chess.WHITE else '...'}"
        when = time.strftime("%d %b %Y", time.localtime(game_row["end_time"])) if game_row.get("end_time") else ""
        if punish:
            note = (f"vs {opp_name}{', ' + when if when else ''}: your opponent played {san_prev}, a mistake. "
                    f"You played {label}{san_played}.")
        else:
            note = (f"vs {opp_name}{', ' + when if when else ''}: after {san_prev} you played {label}{san_played}, "
                    f"which lost about {loss:.0f}% of your winning chances.")
        ply = i + 1
        out.append((f"mine:{game_row['id']}:{ply}", "mine", prev_board.fen(),
                    f"{moves[i - 1].uci()} {best.move.uci()}", "white" if me == chess.WHITE else "black",
                    None, "", op_family,
                    "punish" if punish else "defend", note, " ".join(x.uci() for x in best.pv[1:9]),
                    game_row["id"], ply, game_row.get("url"), san_best))
        if len(out) >= MAX_PER_GAME:
            break
    return out


def save_scanned(conn: sqlite3.Connection, game_id: str, rows: list[tuple]) -> None:
    conn.executemany("""INSERT OR REPLACE INTO puzzles(id, source, fen, moves, color, rating, themes, opening, kind,
                        note, line, game_id, ply, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                     [r[:14] for r in rows])
    conn.execute("INSERT OR REPLACE INTO puzzle_scan(game_id, found) VALUES (?, ?)", (game_id, len(rows)))
    conn.commit()


def games_to_scan(conn: sqlite3.Connection, limit: int) -> list[dict]:
    rows = conn.execute("""SELECT g.id, g.white, g.black, g.end_time, g.url, g.pgn FROM games g
                           LEFT JOIN puzzle_scan s ON s.game_id = g.id
                           WHERE s.game_id IS NULL AND g.time_class != 'bullet'
                           ORDER BY g.end_time DESC LIMIT ?""", (limit,)).fetchall()
    return [dict(r) for r in rows]


def scan_counts(conn: sqlite3.Connection) -> dict:
    total = conn.execute("SELECT count(*) FROM games WHERE time_class != 'bullet'").fetchone()[0]
    done = conn.execute("SELECT count(*), coalesce(sum(found), 0) FROM puzzle_scan").fetchone()
    return {"games": total, "scanned": done[0], "found": done[1]}


# ---------------------------------------------------------------- picking & rating

def rating(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT value FROM kv WHERE key = 'puzzle_rating'").fetchone()
    return json.loads(row[0]) if row else {"rating": START_RATING, "games": 0}


def record(conn: sqlite3.Connection, puzzle_id: str, solved: bool) -> dict:
    """Log an attempt. Only the first try at a Lichess puzzle moves your rating (Elo, K shrinking to 20)."""
    first = conn.execute("SELECT 1 FROM puzzle_attempts WHERE puzzle_id = ? LIMIT 1", (puzzle_id,)).fetchone() is None
    conn.execute("INSERT OR REPLACE INTO puzzle_attempts(puzzle_id, ts, solved, first) VALUES (?, ?, ?, ?)",
                 (puzzle_id, time.time_ns() // 1000, int(solved), int(first)))
    r = rating(conn)
    delta = 0.0
    row = conn.execute("SELECT rating FROM puzzles WHERE id = ?", (puzzle_id,)).fetchone()
    if first and row and row[0] is not None:
        k = max(20.0, 60.0 - 2 * r["games"])
        expected = 1 / (1 + 10 ** ((row[0] - r["rating"]) / 400))
        delta = k * ((1.0 if solved else 0.0) - expected)
        r = {"rating": r["rating"] + delta, "games": r["games"] + 1}
        conn.execute("INSERT OR REPLACE INTO kv(key, value) VALUES ('puzzle_rating', ?)", (json.dumps(r),))
    conn.commit()
    return {**r, "delta": round(delta, 1), "first": first}


def _status_sql() -> str:
    """Per puzzle: attempts, ever solved, last attempt solved?, last attempt time."""
    return """SELECT puzzle_id, count(*) AS tries, max(solved) AS ever,
                     (SELECT solved FROM puzzle_attempts b WHERE b.puzzle_id = a.puzzle_id ORDER BY ts DESC LIMIT 1) AS last,
                     max(ts) AS last_ts
              FROM puzzle_attempts a GROUP BY puzzle_id"""


def pick(conn: sqlite3.Connection, mode: str, value: str | None = None, exclude: str | None = None) -> dict | None:
    """Next puzzle.
    mode: mix | mine | opening (value = family) | theme (value = theme) | retry (ones you got wrong)."""
    r = rating(conn)["rating"]
    seen = f"SELECT puzzle_id FROM ({_status_sql()})"
    ex = exclude or ""
    base = "SELECT * FROM puzzles p WHERE id != ?"
    order_near = "ORDER BY abs(coalesce(rating, ?) - ?) + (abs(random()) % 150)"
    q: tuple[str, tuple] | None = None
    if mode == "retry":
        q = (f"""SELECT p.* FROM puzzles p JOIN ({_status_sql()}) s ON s.puzzle_id = p.id
                 WHERE p.id != ? AND s.last = 0 ORDER BY s.last_ts LIMIT 1""", (ex,))
    elif mode == "mine":
        q = (f"{base} AND source = 'mine' AND id NOT IN ({seen}) ORDER BY game_id DESC, ply LIMIT 1", (ex,))
    elif mode == "opening" and value:      # value: "<family>|<colour>"
        name, _, color = value.partition("|")
        q = (f"{base} AND source = 'lichess' AND opening = ? AND (? = '' OR color = ?) AND id NOT IN ({seen}) "
             f"{order_near} LIMIT 1", (ex, name, color, color, r, r))
    elif mode == "theme" and value:
        q = (f"{base} AND source = 'lichess' AND (' ' || themes || ' ') LIKE ? AND id NOT IN ({seen}) {order_near} LIMIT 1",
             (ex, f"% {value} %", r, r))
    if q is None:   # mix: your own mistakes first (they matter most), then due retries, then near your rating
        n = conn.execute("SELECT count(*) FROM puzzle_attempts").fetchone()[0]
        if n % 3 == 0:
            got = pick(conn, "mine", exclude=ex)
            if got:
                return got
        if n % 5 == 4:
            row = conn.execute(f"""SELECT p.* FROM puzzles p JOIN ({_status_sql()}) s ON s.puzzle_id = p.id
                                   WHERE p.id != ? AND s.last = 0 AND s.last_ts < ? ORDER BY s.last_ts LIMIT 1""",
                               (ex, (time.time() - 3600) * 1e6)).fetchone()
            if row:
                return dict(row)
        q = (f"{base} AND source = 'lichess' AND id NOT IN ({seen}) {order_near} LIMIT 1", (ex, r, r))
    row = conn.execute(*q).fetchone()
    if row is None and mode == "mix":
        return pick(conn, "mine", exclude=ex)
    return dict(row) if row else None


def puzzle_json(conn: sqlite3.Connection, p: dict) -> dict:
    st = conn.execute(f"SELECT tries, ever, last FROM ({_status_sql()}) WHERE puzzle_id = ?", (p["id"],)).fetchone()
    themes = p["themes"].split() if p["themes"] else []
    return {
        "id": p["id"], "source": p["source"], "fen": p["fen"], "moves": p["moves"].split(), "color": p["color"],
        "rating": p["rating"], "themes": [{"key": t, "name": THEME_NAMES.get(t, t)} for t in themes],
        "opening": p["opening"], "kind": p["kind"], "note": p["note"],
        "line": p["line"].split() if p["line"] else [], "game_id": p["game_id"], "ply": p["ply"], "url": p["url"],
        "tries": st[0] if st else 0, "solved_before": bool(st and st[1]),
    }


def overview(conn: sqlite3.Connection) -> dict:
    connect_schema(conn)
    counts = dict(conn.execute("SELECT source, count(*) FROM puzzles GROUP BY source").fetchall())
    ops = conn.execute("""SELECT opening, color, count(*) FROM puzzles WHERE source = 'lichess' AND opening IS NOT NULL
                          GROUP BY opening, color HAVING count(*) >= 30 ORDER BY count(*) DESC""").fetchall()
    imp = conn.execute("SELECT value FROM kv WHERE key = 'lichess_import'").fetchone()
    my_ops = json.loads(imp[0])["openings"] if imp else []
    openings_out = sorted(({"name": o, "color": c, "count": n} for o, c, n in ops if f"{o} ({c})" in my_ops),
                          key=lambda x: my_ops.index(f"{x['name']} ({x['color']})"))   # most played first
    stats = conn.execute(f"""SELECT count(*), coalesce(sum(ever), 0), coalesce(sum(CASE WHEN last = 0 THEN 1 ELSE 0 END), 0)
                             FROM ({_status_sql()})""").fetchone()
    return {
        "lichess": counts.get("lichess", 0), "mine": counts.get("mine", 0),
        "puzzle_db": settings().puzzles_file.exists(),
        "rating": rating(conn), "openings": openings_out,
        "themes": [{"key": t, "name": THEME_NAMES[t]} for t in THEMES],
        "attempted": stats[0], "solved": stats[1], "to_retry": stats[2],
        "scan": scan_counts(conn),
    }
