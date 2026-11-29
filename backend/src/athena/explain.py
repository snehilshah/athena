"""Explain a single move: why the evaluation went up or down.

Everything here is computed from engine lines + static facts (features.py). No AI involved;
the output is a list of plain-language, verifiable reasons. An LLM may later rephrase these,
but never has to invent them.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import chess

from . import features as F
from . import tablebase as tb
from .engine import Line
from .winprob import Judgement, format_cp, judge, win_percent_from_cp

ONLY_MOVE_GAP = 15.0   # winning-chance gap between best and 2nd-best move that makes it an "only move"


@dataclass
class Explanation:
    san: str
    color: chess.Color
    judgement: Judgement
    win_before: float            # mover's winning chance with best play, before the move
    win_after: float             # mover's winning chance after the played move
    cp_before: int
    cp_after: int
    best_san: str | None
    headline: str
    reasons: list[str] = field(default_factory=list)
    best_line: str = ""
    refutation: str = ""         # opponent's best answer to the played move
    alternatives: list[str] = field(default_factory=list)   # other moves about as good as the best
    only_move: bool = False
    found_only_move: bool = False
    only_gap: float = 0.0        # how much worse the 2nd-best move was (winning-chance points)
    played_best: bool = False
    best_pv: list[str] = field(default_factory=list)        # UCI moves, for drawing/previewing on a board
    refutation_pv: list[str] = field(default_factory=list)
    answer_reasons: list[str] = field(default_factory=list)  # the reasons that give the better move away

    @property
    def loss(self) -> float:
        # The engine's own top move can't be a loss: any eval change after it is the engine seeing deeper.
        return 0.0 if self.played_best else max(0.0, self.win_before - self.win_after)

    def to_dict(self) -> dict:
        return {
            "san": self.san, "color": "white" if self.color else "black", "judgement": str(self.judgement),
            "win_before": round(self.win_before, 1), "win_after": round(self.win_after, 1),
            "loss": round(self.loss, 1), "eval_before": format_cp(self.cp_before), "eval_after": format_cp(self.cp_after),
            "best": self.best_san, "headline": self.headline, "reasons": self.reasons, "best_line": self.best_line,
            "refutation": self.refutation, "alternatives": self.alternatives,
            "only_move": self.only_move, "found_only_move": self.found_only_move,
            "best_pv": self.best_pv, "refutation_pv": self.refutation_pv,
            "answer_reasons": self.answer_reasons,
            "punish_reasons": [r for r in self.reasons if r not in self.answer_reasons],
        }


# ---------------------------------------------------------------- helpers

def third_person(text: str, me: chess.Color) -> str:
    """Rewrite 'you/your' (the side that moved) as 'White'/'Black', for boards where you play both sides."""
    import re
    s, o = ("White", "Black") if me == chess.WHITE else ("Black", "White")
    rules = [
        (r"\b[Yy]our opponent's\b", f"{o}'s"), (r"\b[Yy]our opponent\b", o),
        (r"\b[Yy]ou are\b", f"{s} is"), (r"\b[Yy]ou're\b", f"{s} is"), (r"\b[Yy]ou have\b", f"{s} has"),
        (r"\b[Yy]ou lose\b", f"{s} loses"), (r"\b[Yy]ou get\b", f"{s} gets"), (r"\b[Yy]ou need\b", f"{s} needs"),
        (r"\byours\b", f"{s}'s"), (r"\b[Yy]our\b", f"{s}'s"), (r"\b[Yy]ou\b", s),
    ]
    for pat, rep in rules:
        text = re.sub(pat, rep, text)
    return text



def line_text(board: chess.Board, pv: list[chess.Move], max_plies: int = 8) -> str:
    """'15...Nxe4 16.Bxe4 Qxe4' starting from `board`."""
    b = board.copy(stack=False)
    parts = []
    for i, m in enumerate(pv[:max_plies]):
        if m not in b.legal_moves:
            break
        num = b.fullmove_number
        if b.turn == chess.WHITE:
            parts.append(f"{num}.{b.san(m)}")
        else:
            parts.append(f"{num}...{b.san(m)}" if i == 0 else b.san(m))
        b.push(m)
    return " ".join(parts)


def material_after_line(board: chess.Board, pv: list[chess.Move], color: chess.Color, max_plies: int = 10) -> tuple[int, int]:
    """Material change for `color` after following `pv` until the position is quiet. Returns (delta, plies)."""
    b = board.copy(stack=False)
    start = F.material_balance(b, color)
    used = 0
    for m in pv[:max_plies]:
        if m not in b.legal_moves:
            break
        noisy = b.is_capture(m) or b.gives_check(m) or m.promotion
        b.push(m)
        used += 1
        if used >= 2 and not noisy and not _has_good_capture(b):
            break
    return F.material_balance(b, color) - start, used


def _has_good_capture(b: chess.Board) -> bool:
    return any(b.is_capture(m) and F.see(b, m) > 0 for m in b.legal_moves)


def _mate_in(cp: int) -> int | None:
    from .winprob import MATE_SCORE
    if abs(cp) >= MATE_SCORE // 2:
        n = MATE_SCORE - abs(cp)
        return n if cp > 0 else -n
    return None


def _file_names(files: set[int]) -> str:
    return ", ".join(f"{chess.FILE_NAMES[f]}-file" for f in sorted(files))


def _squares(sqs: set[chess.Square]) -> str:
    return ", ".join(chess.square_name(s) for s in sorted(sqs))


# ---------------------------------------------------------------- positional comparison

def positional_differences(after_played: chess.Board, after_best: chess.Board, me: chess.Color, phase: str) -> list[str]:
    """Static differences between the position you chose and the one the best move leads to."""
    out: list[str] = []
    opp = not me
    if phase != "endgame":
        sp, sb = F.king_shield(after_played, me), F.king_shield(after_best, me)
        same_king = after_played.king(me) == after_best.king(me)
        if same_king and sp < sb and F.has_castled_or_can(after_played, me)[0]:
            out.append("It weakens the pawn cover in front of your castled king.")
        elif not same_king and F.has_castled_or_can(after_best, me)[0] and not F.has_castled_or_can(after_played, me)[0]:
            out.append("The best move castles, tucking your king behind its pawns; yours leaves it in the centre.")
        zp, zb = F.king_zone_attacks(after_played, me), F.king_zone_attacks(after_best, me)
        if zp - zb >= 2:
            out.append("It lets more enemy pieces aim at the squares around your king.")
        cp_, rp = F.has_castled_or_can(after_played, me)
        cb, rb = F.has_castled_or_can(after_best, me)
        if not cp_ and not rp and (cb or rb):
            out.append("It gives up the right to castle, leaving your king in the centre.")
    psp, psb = F.pawn_structure(after_played, me), F.pawn_structure(after_best, me)
    if new := psp.isolated - psb.isolated:
        out.append(f"It leaves you with an isolated pawn ({_squares(new)}) that is hard to defend.")
    if new := psp.doubled - psb.doubled:
        out.append(f"It gives you doubled pawns on the {_file_names(new)}.")
    if lost := psb.passed - psp.passed:
        out.append(f"The best move keeps (or creates) a passed pawn ({_squares(lost)}).")
    opp_p, opp_b = F.pawn_structure(after_played, opp), F.pawn_structure(after_best, opp)
    if new := opp_p.passed - opp_b.passed:
        out.append(f"It allows your opponent a passed pawn ({_squares(new)}).")
    if fixed := opp_b.isolated - opp_p.isolated:
        out.append(f"The best move would saddle your opponent with a weak isolated pawn ({_squares(fixed)}).")
    if phase == "opening":
        up, ub = F.undeveloped_minors(after_played, me), F.undeveloped_minors(after_best, me)
        if up > ub:
            out.append("The best move develops a piece; yours leaves development behind.")
    if after_played.is_check() or after_best.is_check():
        return out  # mobility comparisons are meaningless when someone is in check
    mp, mb = F.mobility(after_played, me), F.mobility(after_best, me)
    if mb - mp >= 6 and mp < 0.8 * mb:
        out.append(f"Your pieces have less room: {mp} possible moves vs {mb} after the best move.")
    op_, ob = F.mobility(after_played, opp), F.mobility(after_best, opp)
    if op_ - ob >= 6 and op_ > 1.2 * ob:
        out.append(f"Your opponent's pieces become more active ({op_} possible moves vs {ob}).")
    return out


def _fork(after: chess.Board, move: chess.Move, me: chess.Color) -> str | None:
    """The moved piece attacks two targets at once (the king counts): one of them is going to fall."""
    sq = move.to_square
    piece = after.piece_at(sq)
    if piece is None:
        return None
    mover = F.piece_value(piece)

    def worth_taking(t: chess.Square) -> bool:
        victim = after.piece_at(t)
        if victim is None or victim.color == me or victim.piece_type == chess.KING:
            return False
        v = F.piece_value(victim)
        return v > mover or (v >= 3 and not after.is_attacked_by(not me, t))
    targets = sorted((t for t in after.attacks(sq) if worth_taking(t)),
                     key=lambda t: F.piece_value(after.piece_at(t)), reverse=True)
    if after.is_check() and after.king(not me) in after.attacks(sq):
        if targets:
            return f"Fork: the {F.NAMES[piece.piece_type]} gives check and attacks the {F.describe(after, targets[0])}."
        return None
    if len(targets) >= 2:
        a, b = (F.describe(after, t) for t in targets[:2])
        return f"Fork: the {F.NAMES[piece.piece_type]} attacks the {a} and the {b} at once."
    return None


def what_move_does(before: chess.Board, move: chess.Move, me: chess.Color) -> list[str]:
    """Positive description of a move: captures, checks, threats, development, defence."""
    out: list[str] = []
    after = before.copy(stack=False)
    san = before.san(move)
    after.push(move)
    if after.is_checkmate():
        return [f"{san} is checkmate!"]
    if fork := _fork(after, move, me):
        out.append(fork)
    after = before.copy(stack=False)
    if before.is_castling(move):
        out.append("Castles: king safe, rook into play.")
    elif before.is_capture(move):
        gain = F.see(before, move)
        behind = -F.material_balance(before, me)  # > 0: the opponent just took something
        if 0 < gain <= behind:
            even = "material is level again" if gain == behind else "it wins back material"
            out.append(f"Takes back ({san}): {even}.")
        elif gain > 0:
            out.append(f"Wins {F.material_words(gain)}.")
        elif gain == 0:
            out.append("Trades evenly.")
    after.push(move)
    if after.is_check() and not fork:
        out.append("Gives check.")
    p = before.piece_at(move.from_square)
    home_rank = 0 if me == chess.WHITE else 7
    if p and p.piece_type in (chess.KNIGHT, chess.BISHOP) and chess.square_rank(move.from_square) == home_rank:
        out.append("Brings a new piece into play.")
    if p and p.piece_type == chess.PAWN and move.to_square in (chess.D4, chess.E4, chess.D5, chess.E5):
        out.append("Grabs the centre.")
    old_threats = {t.move for t in F.threats(before, me)}
    new_threats = [t for t in F.threats(after, me) if t.move not in old_threats]
    if new_threats and not fork:
        t = new_threats[0]
        out.append(f"Threatens {t.text(after)}.")
    hung_before = dict(F.hanging(before, me))
    hung_after = dict(F.hanging(after, me))
    saved = [s for s in hung_before if s not in hung_after and s != move.from_square]
    if move.from_square in hung_before and move.to_square not in hung_after:
        out.append(f"Saves the attacked {F.NAMES[p.piece_type]}.")
    elif saved:
        out.append(f"Defends your {F.describe(before, saved[0])}.")
    # opening ideas, in plain words
    rank = 0 if me == chess.WHITE else 7
    f_sq, g_sq = chess.square(5, rank), chess.square(6, rank)
    if (after.has_kingside_castling_rights(me) and not before.is_castling(move)
            and move.from_square in (f_sq, g_sq) and not after.piece_at(f_sq) and not after.piece_at(g_sq)):
        out.append("Clears the way to castle.")
    if p and p.piece_type == chess.PAWN and not before.is_capture(move):
        hit = [sq for sq in after.attacks(move.to_square)
               if (q := after.piece_at(sq)) and q.color != me and sq in (chess.D4, chess.E4, chess.D5, chess.E5)]
        if hit and not new_threats and "Grabs the centre." not in out:
            out.append(f"Attacks the {F.describe(after, hit[0])}.")
    return out


# ---------------------------------------------------------------- main entry

def explain(board: chess.Board, move: chess.Move, lines_before: list[Line], lines_after: list[Line],
            cp_after_override: int | None = None, ply: int = 0) -> Explanation:
    """
    board         position before the move (not modified)
    lines_before  engine lines for the mover in `board`, best first
    lines_after   engine lines for the opponent after `move`, best first (empty if game over)
    """
    me = board.turn
    san = board.san(move)
    after = board.copy(stack=False)
    after.push(move)
    phase = F.phase(board, ply)

    best = lines_before[0] if lines_before else None
    cp_before = best.cp if best else 0
    if cp_after_override is not None:
        cp_after = cp_after_override
    elif after.is_checkmate():
        cp_after = 100_000
    elif lines_after:
        cp_after = -lines_after[0].cp
    else:
        cp_after = 0
    win_before = win_percent_from_cp(cp_before)
    win_after = win_percent_from_cp(cp_after)
    played_is_best = best is not None and best.move == move
    loss = 0.0 if played_is_best else max(0.0, win_before - win_after)
    j = judge(loss, played_is_best)

    exp = Explanation(san, me, j, win_before, win_after, cp_before, cp_after,
                      board.san(best.move) if best else None, headline="", played_best=played_is_best)
    if best:
        exp.best_line = line_text(board, best.pv)
        exp.best_pv = [m.uci() for m in best.pv[:10]]
        exp.alternatives = [board.san(l.move) for l in lines_before[1:]
                            if best.win - l.win < 2.0 and l.move != move]
    if lines_after:
        exp.refutation = line_text(after, lines_after[0].pv)
        exp.refutation_pv = [m.uci() for m in lines_after[0].pv[:10]]

    # Only-move detection (engine) — refined by the tablebase below when it applies.
    if len(lines_before) >= 2 and lines_before[0].win - lines_before[1].win >= ONLY_MOVE_GAP:
        exp.only_move = True
        exp.found_only_move = played_is_best
        exp.only_gap = lines_before[0].win - lines_before[1].win

    reasons = exp.reasons
    tb_note = _tablebase_note(board, move, exp)

    if not j.is_error:
        exp.headline = _good_headline(exp)
        if exp.only_move and exp.found_only_move:
            reasons.append("This was the only good move here — every alternative was clearly worse. Well found.")
        reasons.extend(what_move_does(board, move, me))
        if tb_note:
            reasons.append(tb_note)
        drift = exp.win_after - exp.win_before
        if played_is_best and abs(drift) >= 5:
            word = "better" if drift > 0 else "worse"
            reasons.append(
                f"The eval moved {format_cp(cp_before)} → {format_cp(cp_after)} even though this was the engine's top move. "
                f"That's not your fault: one move deeper, the engine sees the position was already {word} for you than "
                f"its first estimate showed. Nothing better was available here.")
        elif abs(drift) < 2 and abs(cp_after - cp_before) >= 20:
            reasons.append(
                f"Eval {format_cp(cp_before)} → {format_cp(cp_after)} looks like a change, but your winning chances "
                f"stay ~{win_after:.0f}%. Small eval-bar wiggles like this are engine noise, not a mistake.")
        if exp.alternatives:
            reasons.append(f"Equally good options were: {', '.join(exp.alternatives)}.")
        return exp

    # ---- it was an error: find the concrete reason, most concrete first
    exp.headline = (f"{str(j).capitalize()}: winning chances {win_before:.0f}% → {win_after:.0f}% "
                    f"(eval {format_cp(cp_before)} → {format_cp(cp_after)}).")
    concrete = False

    if tb_note:
        reasons.append(tb_note)
        concrete = True

    mate_against = _mate_in(-lines_after[0].cp) if lines_after else None
    if mate_against is not None and mate_against < 0:
        reasons.append(f"It allows a forced checkmate in {-mate_against}: {exp.refutation}.")
        concrete = True
    mate_for = _mate_in(cp_before)
    if mate_for is not None and mate_for > 0 and not played_is_best:
        reasons.append(f"You had a forced checkmate in {mate_for}: {exp.best_line}.")
        concrete = True

    if not concrete and lines_after:
        swing_played, _ = material_after_line(after, lines_after[0].pv, me)
        swing_best = 0
        if best:
            b2 = board.copy(stack=False)
            swing_best, _ = material_after_line(b2, best.pv, me)
        # immediate material from the move itself (e.g. you captured something first)
        own_capture = F.material_balance(after, me) - F.material_balance(board, me)
        net_played = own_capture + swing_played
        key = _key_loss(after, lines_after[0].pv, me)
        if key:
            reasons.append(key)
            concrete = True
        king_line = _king_attack(after, lines_after[0].pv, me)
        if king_line and not key:
            reasons.append(f"Your king is exposed and comes under attack: {king_line}.")
            concrete = True
        if net_played < 0 and not key:
            hung_new = [(s, g) for s, g in F.hanging(after, me) if s not in dict(F.hanging(board, me))]
            ignored = _ignored_threat(board, after, me)
            if hung_new:
                sq, _g = hung_new[0]
                reasons.append(f"It leaves your {F.describe(after, sq)} hanging — it can be won.")
            elif ignored:
                reasons.append(f"Your opponent was already threatening {ignored}, and this move doesn't deal with it.")
            reasons.append(f"After {exp.refutation} you lose {F.material_words(-net_played)}.")
            concrete = True
        elif net_played < 0:
            reasons.append(f"Overall, after {exp.refutation} you are {F.material_words(-net_played)} down.")
        if swing_best - net_played >= 2 and best and best.move != move:
            gain_txt = F.material_words(swing_best) if swing_best > 0 else None
            if gain_txt:
                reasons.append(f"Instead, {exp.best_san} wins {gain_txt}: {exp.best_line}.")
            else:
                reasons.append(f"{exp.best_san} keeps your material safe: {exp.best_line}.")
            concrete = True

    if best and best.move != move:
        after_best = board.copy(stack=False)
        after_best.push(best.move)
        pos = positional_differences(after, after_best, me, phase)
        if pos and not concrete:
            reasons.append("No material is lost right away; the problem is positional:")
        reasons.extend(pos)
        concrete = concrete or bool(pos)
        does = what_move_does(board, best.move, me)
        if does:
            reasons.append(f"What {exp.best_san} does: " + " ".join(does))

    if not concrete:
        reasons.append(
            "The difference is long-term and not a single tactic. Compare the engine's plan "
            f"({exp.best_line}) with what happens after your move ({exp.refutation}).")
    if exp.only_move:
        reasons.append(f"This was an 'only move' position: {exp.best_san} was the one move that held.")
    if exp.alternatives:
        reasons.append(f"Other good moves: {', '.join(exp.alternatives)}.")
    answer = ("You had a forced checkmate", "Instead, ", f"{exp.best_san} keeps", "What ", "This was an 'only move'",
              "Other good moves", "The difference is long-term")
    exp.answer_reasons = [r for r in reasons if r.startswith(answer)]
    return exp


def _key_loss(after: chess.Board, pv: list[chess.Move], me: chess.Color, plies: int = 6) -> str | None:
    """Find the opponent capture in the refutation that really costs you a piece, and say how it happens
    (fork / trapped piece / simply hanging). Pawn grabs and even trades are ignored."""
    b = after.copy(stack=False)
    start = F.material_balance(b, me)
    setup: chess.Move | None = None          # opponent's previous move in the line
    setup_board: chess.Board | None = None
    for m in pv[:plies]:
        if m not in b.legal_moves:
            return None
        if b.turn != me and b.is_capture(m):
            victim = b.piece_at(m.to_square)
            num = f"{b.fullmove_number}..." if b.turn == chess.BLACK else f"{b.fullmove_number}."
            san = num + b.san(m)
            what = F.describe(b, m.to_square)
            capture_board = b.copy(stack=False)
            b.push(m)
            down = start - F.material_balance(b, me)
            if victim and victim.piece_type != chess.PAWN and down >= 2:
                if setup is not None and setup_board is not None:
                    sb = setup_board.copy(stack=False)
                    s_san = (f"{sb.fullmove_number}..." if sb.turn == chess.BLACK else f"{sb.fullmove_number}.") + sb.san(setup)
                    sb.push(setup)
                    hits = sb.attacks(setup.to_square)
                    king_hit = sb.is_check() and sb.king(me) in hits
                    others = [sq for sq in hits if (p := sb.piece_at(sq)) and p.color == me
                              and p.piece_type not in (chess.PAWN, chess.KING) and sq != m.to_square]
                    if m.to_square in hits and king_hit:
                        return f"{s_san} is a fork: it gives check and attacks your {what} at the same time, so {san} wins it."
                    same = (q := sb.piece_at(m.to_square)) is not None and q.color == me and q.piece_type == victim.piece_type
                    if m.to_square in hits and others and same and setup.to_square == m.from_square:
                        return (f"{s_san} is a double attack on your {what} and your {F.describe(sb, others[0])}; "
                                f"you can't save both, and {san} wins one.")
                if _was_trapped(after, pv, m, me):
                    return f"Your {what} gets trapped — it has nowhere safe to go — and {san} wins it."
                return f"The key point: {san} wins your {what}."
            setup, setup_board = m, capture_board
            continue
        if b.turn != me:
            setup, setup_board = m, b.copy(stack=False)
        b.push(m)
    return None


def _was_trapped(after: chess.Board, pv: list[chess.Move], capture: chess.Move, me: chess.Color) -> bool:
    """Was the captured piece trapped at your last turn before the capture?"""
    b = after.copy(stack=False)
    last_mine: chess.Board | None = None
    for m in pv:
        if m == capture:
            break
        if b.turn == me:
            last_mine = b.copy(stack=False)
        b.push(m)
    if last_mine is None:
        return False
    # the piece may have moved since; only judge if it was on the capture square then
    return F.trapped(last_mine, capture.to_square)


def _king_attack(after: chess.Board, pv: list[chess.Move], me: chess.Color, plies: int = 4) -> str | None:
    """If the refutation starts hitting your uncastled king with checks, return that bit of the line."""
    castled, _ = F.has_castled_or_can(after, me)
    if castled:
        return None
    b = after.copy(stack=False)
    checks = 0
    for m in pv[:plies]:
        if m not in b.legal_moves:
            break
        if b.turn != me and b.gives_check(m):
            checks += 1
        b.push(m)
    return line_text(after, pv, plies) if checks else None


def _good_headline(exp: Explanation) -> str:
    j = exp.judgement
    base = {Judgement.BEST: "Best move.", Judgement.GOOD: "Good move.", Judgement.OK: "Playable move."}[j]
    tail = f" Winning chances {exp.win_before:.0f}% → {exp.win_after:.0f}%."
    if j != Judgement.BEST and exp.best_san:
        tail += f" Engine's top choice was {exp.best_san}."
    return base + tail


def _ignored_threat(before: chess.Board, after: chess.Board, me: chess.Color) -> str | None:
    """A capture the opponent threatened before your move that still works after it."""
    for t in F.threats(before, not me):
        if t.mate or t.gain <= 0:
            continue
        if t.move in after.legal_moves and after.is_capture(t.move) and F.see(after, t.move) > 0:
            return t.text(before)
    return None


def _tablebase_note(board: chess.Board, move: chess.Move, exp: Explanation) -> str | None:
    if not tb.in_range(board):
        return None
    results = tb.move_results(board)
    if move not in results:
        return None
    best_r = max(results.values())
    played_r = results[move]
    holders = [m for m, r in results.items() if tb.simple(r) == tb.simple(best_r)]
    if tb.simple(played_r) != tb.simple(best_r):
        return (f"Tablebase (exact): this turns a {tb.simple(best_r)} into a {tb.simple(played_r)}. "
                f"Moves that keep the {tb.simple(best_r)}: {', '.join(board.san(m) for m in holders[:5])}.")
    if len(holders) == 1 and tb.simple(best_r) != "loss":
        exp.only_move = True
        exp.found_only_move = True
        return f"Tablebase (exact): {exp.san} is the ONLY move that keeps the {tb.simple(best_r)}."
    return f"Tablebase (exact): the position stays a {tb.simple(played_r)}."
