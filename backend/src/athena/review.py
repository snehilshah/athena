"""Full game review: every move judged in winning chances, explained, and the turning points picked out."""

from __future__ import annotations

import io
from dataclasses import dataclass, field
from typing import Callable

import chess
import chess.pgn

from . import features as F
from . import openings
from .engine import Engine, terminal_cp
from .explain import Explanation, explain
from .winprob import Judgement, format_cp


@dataclass
class MoveReview:
    ply: int
    color: chess.Color
    move_label: str          # "12." or "12..."
    fen_before: str
    uci: str
    phase: str
    exp: Explanation

    @property
    def is_white(self) -> bool:
        return self.color == chess.WHITE

    def white_win_after(self) -> float:
        return self.exp.win_after if self.is_white else 100 - self.exp.win_after

    def to_dict(self) -> dict:
        after = chess.Board(self.fen_before)
        after.push(chess.Move.from_uci(self.uci))
        return {"ply": self.ply, "label": self.move_label, "fen_before": self.fen_before, "fen_after": after.fen(),
                "uci": self.uci, "phase": self.phase,
                "white_eval_after": format_cp(self.exp.cp_after if self.is_white else -self.exp.cp_after),
                **self.exp.to_dict()}


@dataclass
class Moment:
    ply: int
    kind: str                # blunder | mistake | missed_only_move | found_only_move | missed_punish | turning_point
    note: str


@dataclass
class GameReview:
    headers: dict[str, str]
    user_color: chess.Color | None
    opening: str | None
    eco: str | None
    left_book_ply: int
    moves: list[MoveReview]
    moments: list[Moment] = field(default_factory=list)

    def by_ply(self, ply: int) -> MoveReview:
        return self.moves[ply - 1]

    def white_curve(self) -> list[float]:
        start = self.moves[0].exp.win_before if self.moves else 50.0
        return [start] + [m.white_win_after() for m in self.moves]

    def stats(self, color: chess.Color) -> dict:
        mine = [m for m in self.moves if m.color == color]
        out: dict = {j: sum(1 for m in mine if m.exp.judgement == j) for j in
                     (Judgement.INACCURACY, Judgement.MISTAKE, Judgement.BLUNDER)}
        for ph in ("opening", "middlegame", "endgame"):
            pm = [m.exp.loss for m in mine if m.phase == ph]
            out[ph] = (sum(pm) / len(pm), len(pm)) if pm else None
        return out

    def to_dict(self) -> dict:
        color = {chess.WHITE: "white", chess.BLACK: "black", None: None}[self.user_color]
        return {"headers": self.headers, "user_color": color, "opening": self.opening, "eco": self.eco,
                "left_book_ply": self.left_book_ply, "moves": [m.to_dict() for m in self.moves],
                "moments": [m.__dict__ for m in self.moments], "white_curve": [round(x, 1) for x in self.white_curve()]}


def read_pgn(pgn: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        raise ValueError("Could not read a game from that PGN.")
    return game


def user_color(game: chess.pgn.Game, username: str) -> chess.Color | None:
    u = username.lower()
    if game.headers.get("White", "").lower() == u:
        return chess.WHITE
    if game.headers.get("Black", "").lower() == u:
        return chess.BLACK
    return None


def review(pgn: str, engine: Engine, username: str = "", nodes: int | None = None,
           progress: Callable[[int, int], None] | None = None) -> GameReview:
    game = read_pgn(pgn)
    start = game.board()
    moves = list(game.mainline_moves())
    boards = [start.copy(stack=False)]
    b = start.copy()
    for m in moves:
        b.push(m)
        boards.append(b.copy(stack=True))

    analyses = []
    for i, bd in enumerate(boards):
        analyses.append(engine.analyse(bd, nodes=nodes) if not bd.is_game_over() else [])
        if progress:
            progress(i + 1, len(boards))
    if engine.conn is not None:
        engine.conn.commit()

    reviews: list[MoveReview] = []
    for i, m in enumerate(moves):
        before = boards[i]
        after = boards[i + 1]
        override = None
        t = terminal_cp(after)
        if t is not None:
            override = -t  # mover's view: opponent mated -> +mate, draw -> 0
        exp = explain(before, m, analyses[i], analyses[i + 1], cp_after_override=override, ply=i + 1)
        label = f"{before.fullmove_number}." if before.turn == chess.WHITE else f"{before.fullmove_number}..."
        reviews.append(MoveReview(i + 1, before.turn, label, before.fen(), m.uci(), F.phase(before, i + 1), exp))

    info = openings.identify(moves, start)
    rv = GameReview(dict(game.headers), user_color(game, username) if username else None,
                    info.opening.name if info.opening else None, info.opening.eco if info.opening else None,
                    info.last_book_ply, reviews)
    rv.moments = find_moments(rv)
    return rv


def _trivial(rv: GameReview, m: MoveReview) -> bool:
    """Only-moves that any player finds: recaptures, winning captures, forced replies."""
    b = chess.Board(m.fen_before)
    mv = chess.Move.from_uci(m.uci)
    if b.legal_moves.count() <= 2:
        return True
    if b.is_capture(mv) and F.see(b, mv) >= 1:
        return True
    prev = rv.moves[m.ply - 2] if m.ply >= 2 else None
    return bool(prev and chess.Move.from_uci(prev.uci).to_square == mv.to_square and b.is_capture(mv))


def find_moments(rv: GameReview, max_errors: int = 6, max_found: int = 3) -> list[Moment]:
    focus = [rv.user_color] if rv.user_color is not None else [chess.WHITE, chess.BLACK]
    mine = [m for m in rv.moves if m.color in focus]
    out: dict[int, Moment] = {}

    def prev_of(m: MoveReview) -> MoveReview | None:
        return rv.moves[m.ply - 2] if m.ply >= 2 else None

    errors = sorted((m for m in mine if m.exp.judgement in (Judgement.MISTAKE, Judgement.BLUNDER)),
                    key=lambda m: m.exp.loss, reverse=True)[:max_errors]
    for m in errors:
        note = f"gave away {m.exp.loss:.0f}% winning chances"
        p = prev_of(m)
        if p and p.exp.judgement in (Judgement.MISTAKE, Judgement.BLUNDER):
            note += f"; right after opponent's {p.exp.judgement} {p.move_label}{p.exp.san} — {m.exp.best_san} would punish it"
        kind = "missed_only_move" if m.exp.only_move else str(m.exp.judgement)
        out[m.ply] = Moment(m.ply, kind, note)

    for m in mine:
        if m.ply in out:
            continue
        if m.exp.only_move and not m.exp.found_only_move and m.exp.judgement.is_error:
            out[m.ply] = Moment(m.ply, "missed_only_move", f"only {m.exp.best_san} held the position")
        elif m.exp.judgement.is_error and ((m.exp.win_before >= 70 > m.exp.win_after) or (m.exp.win_before >= 30 > m.exp.win_after)):
            out[m.ply] = Moment(m.ply, "turning_point", f"position went from {_band(m.exp.win_before)} to {_band(m.exp.win_after)}")

    found = sorted((m for m in mine if m.exp.found_only_move and m.ply not in out and not _trivial(rv, m)),
                   key=lambda m: m.exp.only_gap, reverse=True)[:max_found]
    for m in found:
        out[m.ply] = Moment(m.ply, "found_only_move", f"the only good move; the next best was {m.exp.only_gap:.0f}% worse")
    return [out[k] for k in sorted(out)]


def _band(win: float) -> str:
    if win >= 70:
        return "winning"
    if win >= 55:
        return "better"
    if win > 45:
        return "equal"
    if win > 30:
        return "worse"
    return "losing"
