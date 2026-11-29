"""Convert engine scores into winning chances and judge moves by how much winning chance they lose.

Centipawns are misleading for learners: +4.5 -> +3.8 changes nothing in practice, while
+0.3 -> -0.4 can matter. Winning chance (0-100 %) is what actually changes the result.
The curve is the one Lichess fitted on real human games.
"""

from __future__ import annotations

import math
from enum import StrEnum

import chess.engine

MATE_SCORE = 100_000


def win_percent_from_cp(cp: int) -> float:
    """Winning chance (0..100) for the side the cp score is relative to."""
    if cp >= MATE_SCORE // 2:
        return 100.0
    if cp <= -MATE_SCORE // 2:
        return 0.0
    cp = max(-1000, min(1000, cp))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def score_to_cp(score: chess.engine.Score) -> int:
    """Centipawns with mates mapped to +-MATE_SCORE (closer mates score higher)."""
    return score.score(mate_score=MATE_SCORE)


class Judgement(StrEnum):
    BEST = "best"
    GOOD = "good"
    OK = "ok"
    INACCURACY = "inaccuracy"
    MISTAKE = "mistake"
    BLUNDER = "blunder"

    @property
    def is_error(self) -> bool:
        return self in (Judgement.INACCURACY, Judgement.MISTAKE, Judgement.BLUNDER)


# Thresholds in winning-chance percentage points lost (Lichess uses 5 / 10 / 15).
GOOD_MAX = 2.0
OK_MAX = 5.0
INACCURACY_MAX = 10.0
MISTAKE_MAX = 15.0


def judge(loss: float, played_is_best: bool) -> Judgement:
    if played_is_best or loss < 0.5:
        return Judgement.BEST
    if loss < GOOD_MAX:
        return Judgement.GOOD
    if loss < OK_MAX:
        return Judgement.OK
    if loss < INACCURACY_MAX:
        return Judgement.INACCURACY
    if loss < MISTAKE_MAX:
        return Judgement.MISTAKE
    return Judgement.BLUNDER


def format_cp(cp: int) -> str:
    """Human eval string like the eval bar: +1.3, -0.4, #3, #-2."""
    if abs(cp) >= MATE_SCORE // 2:
        moves = MATE_SCORE - abs(cp)  # python-chess: Mate(n).score(mate_score=M) == M - n
        return f"#{moves}" if cp > 0 else f"#-{moves}"
    if abs(cp) >= 15000:  # Stockfish's tablebase-win scores (~20000 minus distance): a known win, mate not yet seen
        return "+TB" if cp > 0 else "-TB"
    return f"{cp / 100:+.1f}"
