"""Exact endgame results from local Syzygy tablebases (positions with up to 5 pieces)."""

from __future__ import annotations

from functools import cache

import chess
import chess.syzygy

from .config import settings

MAX_PIECES = 5
WDL_WORDS = {2: "win", 1: "win (but drawn by the 50-move rule)", 0: "draw", -1: "loss (but saved by the 50-move rule)", -2: "loss"}


@cache
def _tablebase() -> chess.syzygy.Tablebase | None:
    d = settings().syzygy_dir
    if not d.exists():
        return None
    return chess.syzygy.open_tablebase(str(d))


def in_range(board: chess.Board) -> bool:
    return chess.popcount(board.occupied) <= MAX_PIECES and not board.castling_rights


def wdl(board: chess.Board) -> int | None:
    """Result for the side to move: 2 win, 0 draw, -2 loss (+-1 = 50-move-rule cases). None if unknown."""
    tb = _tablebase()
    if tb is None or not in_range(board):
        return None
    try:
        return tb.probe_wdl(board)
    except (KeyError, chess.syzygy.MissingTableError):
        return None


def simple(w: int | None) -> str | None:
    if w is None:
        return None
    return "win" if w > 0 else "loss" if w < 0 else "draw"


def result_after(board: chess.Board, move: chess.Move) -> int | None:
    """Tablebase result for the side that plays `move`, after it is played."""
    board.push(move)
    try:
        if board.is_checkmate():
            return 2
        if board.is_stalemate() or board.is_insufficient_material():
            return 0
        w = wdl(board)
        return -w if w is not None else None
    finally:
        board.pop()


def move_results(board: chess.Board) -> dict[chess.Move, int]:
    """Tablebase result of every legal move for the side to move."""
    out = {}
    for m in board.legal_moves:
        r = result_after(board, m)
        if r is not None:
            out[m] = r
    return out
