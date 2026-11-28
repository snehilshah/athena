"""Maia: a neural net trained to play like humans of a given rating (runs inside lc0, CPU only).

We ask for one node of search, which returns Maia's *policy*: the probability that a player of that
rating picks each move. That's how Athena knows which replies people at your level actually make.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import threading

import chess

from .config import settings

RATINGS = (1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900)
_P = re.compile(r"^info string (\S+)\s.*\(P:\s*([\d.]+)%\)")


class Maia:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: subprocess.Popen[str] | None = None
        self._rating: int | None = None

    def _send(self, cmd: str) -> None:
        assert self._proc and self._proc.stdin
        self._proc.stdin.write(cmd + "\n")
        self._proc.stdin.flush()

    def _read_until(self, token: str) -> list[str]:
        assert self._proc and self._proc.stdout
        out = []
        for line in self._proc.stdout:
            line = line.rstrip("\n")
            out.append(line)
            if line.startswith(token):
                break
        return out

    def _start(self) -> None:
        exe = shutil.which("lc0")
        if not exe:
            raise RuntimeError("lc0 is not installed (brew install lc0)")
        cmd = [exe]
        if shutil.which("nice"):
            cmd = ["nice", "-n", "10", *cmd]
        self._proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                      text=True, bufsize=1)
        self._send("uci")
        self._read_until("uciok")
        self._send("setoption name VerboseMoveStats value true")
        self._send("setoption name Threads value 1")
        self._rating = None

    def _set_rating(self, rating: int) -> None:
        if rating == self._rating:
            return
        weights = settings().maia_dir / f"maia-{rating}.pb.gz"
        if not weights.exists():
            raise RuntimeError(f"Missing Maia model {weights.name}")
        self._send(f"setoption name WeightsFile value {weights}")
        self._send("isready")
        self._read_until("readyok")
        self._rating = rating

    def policy(self, start: chess.Board, moves: list[chess.Move], rating: int = 1100) -> list[tuple[chess.Move, float]]:
        """Probability of each legal move for a `rating` player, most likely first. `moves` gives Maia the game
        history (it plays better with it)."""
        rating = min(RATINGS, key=lambda r: abs(r - rating))
        board = start.copy()
        for m in moves:
            board.push(m)
        if board.is_game_over():
            return []
        with self._lock:
            if self._proc is None or self._proc.poll() is not None:
                self._start()
            self._set_rating(rating)
            pos = "startpos" if start.fen() == chess.STARTING_FEN else f"fen {start.fen()}"
            self._send(f"position {pos}" + (" moves " + " ".join(m.uci() for m in moves) if moves else ""))
            self._send("go nodes 1")
            lines = self._read_until("bestmove")
        probs: dict[chess.Move, float] = {}
        for line in lines:
            if (m := _P.match(line)) and m.group(1) != "node":
                mv = _legal(board, m.group(1))
                if mv:
                    probs[mv] = float(m.group(2)) / 100
        return sorted(probs.items(), key=lambda kv: kv[1], reverse=True)


def _legal(board: chess.Board, uci: str) -> chess.Move | None:
    """lc0 may write castling as king-takes-rook (e1h1); map it to the normal move."""
    try:
        mv = chess.Move.from_uci(uci)
    except ValueError:
        return None
    if mv in board.legal_moves:
        return mv
    for m in board.legal_moves:
        if board.is_castling(m) and m.from_square == mv.from_square and board.piece_at(mv.to_square) \
                and board.piece_at(mv.to_square).piece_type == chess.ROOK:
            return m
    return None


maia = Maia()
