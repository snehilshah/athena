"""Stockfish wrapper: multi-line analysis, cached in SQLite, scores in winning chances."""

from __future__ import annotations

import shutil
import sqlite3
from dataclasses import dataclass

import chess
import chess.engine

from . import db
from .config import settings
from .winprob import score_to_cp, win_percent_from_cp


@dataclass(frozen=True)
class Line:
    """One candidate line. `cp` and `win` are from the point of view of the side to move."""

    pv: list[chess.Move]
    cp: int

    @property
    def move(self) -> chess.Move:
        return self.pv[0]

    @property
    def win(self) -> float:
        return win_percent_from_cp(self.cp)


def terminal_cp(board: chess.Board) -> int | None:
    """Score of a finished position for the side to move, or None if the game goes on."""
    if board.is_checkmate():
        return -100_000
    if (board.is_stalemate() or board.is_insufficient_material() or board.is_repetition(3)
            or board.is_fifty_moves()):
        return 0
    return None


class Engine:
    def __init__(self, conn: sqlite3.Connection | None = None):
        s = settings()
        cmd = [s.stockfish_path]
        if s.nice > 0 and shutil.which("nice"):
            cmd = ["nice", "-n", str(s.nice), *cmd]
        self._engine = chess.engine.SimpleEngine.popen_uci(cmd)
        options = {"Threads": s.threads, "Hash": s.hash_mb}
        if s.syzygy_dir.exists():
            options["SyzygyPath"] = str(s.syzygy_dir)
        self._engine.configure(options)
        self.conn = conn

    def close(self) -> None:
        self._engine.quit()

    def __enter__(self) -> "Engine":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def analyse(self, board: chess.Board, nodes: int | None = None, multipv: int | None = None,
                cache: bool = True) -> list[Line]:
        """Best lines for the side to move, best first. Empty list if the game is over.
        cache=False: neither read nor write the SQLite cache (cheap scans that shouldn't wear the SSD)."""
        s = settings()
        nodes = nodes or s.nodes
        multipv = multipv or s.multipv
        if board.is_game_over():
            return []
        epd = board.epd()
        if self.conn is not None and cache:
            cached = db.get_eval(self.conn, epd, nodes, multipv)
            if cached is not None:
                return [Line([chess.Move.from_uci(u) for u in c["pv"]], c["cp"]) for c in cached]

        infos = self._engine.analyse(board, chess.engine.Limit(nodes=nodes, depth=s.max_depth), multipv=multipv)
        lines = []
        for info in infos:
            pv = info.get("pv")
            if not pv:
                continue
            lines.append(Line(list(pv), score_to_cp(info["score"].pov(board.turn))))
        lines.sort(key=lambda l: l.cp, reverse=True)

        if self.conn is not None and lines and cache:
            db.put_eval(self.conn, epd, nodes, multipv, [{"pv": [m.uci() for m in l.pv], "cp": l.cp} for l in lines])
        return lines

    def commit(self) -> None:
        if self.conn is not None:
            self.conn.commit()

    def eval_cp(self, board: chess.Board, nodes: int | None = None) -> int:
        """Single score for the side to move (handles finished games)."""
        t = terminal_cp(board)
        if t is not None:
            return t
        lines = self.analyse(board, nodes=nodes, multipv=1)
        return lines[0].cp if lines else 0
