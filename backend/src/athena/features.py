"""Static chess facts about a position, computed by code (no engine, no AI).

These are the building blocks the explainer compares before/after a move:
material, hanging pieces, threats, pawn structure, king safety, development.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import chess

VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}
NAMES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
         chess.QUEEN: "queen", chess.KING: "king"}


def piece_value(piece: chess.Piece | None) -> int:
    return VALUES[piece.piece_type] if piece else 0


def describe(board: chess.Board, square: chess.Square) -> str:
    """'knight on f3'"""
    p = board.piece_at(square)
    return f"{NAMES[p.piece_type]} on {chess.square_name(square)}" if p else chess.square_name(square)


def material(board: chess.Board, color: chess.Color) -> int:
    return sum(VALUES[p.piece_type] for p in board.piece_map().values() if p.color == color)


def material_balance(board: chess.Board, color: chess.Color) -> int:
    return material(board, color) - material(board, not color)


def material_words(points: int) -> str:
    """Rough human wording for a material amount."""
    names = {1: "a pawn", 2: "two pawns' worth", 3: "a piece", 4: "a piece and a pawn", 5: "a rook",
             6: "a rook and a pawn", 9: "a queen"}
    if points in names:
        return names[points]
    return f"{points} points of material"


# ---------------------------------------------------------------- exchanges

def _capture_value(board: chess.Board, move: chess.Move) -> int:
    if board.is_en_passant(move):
        return 1
    return piece_value(board.piece_at(move.to_square))


def _best_recapture_gain(board: chess.Board, square: chess.Square) -> int:
    """Gain for the side to move from capturing on `square` with its cheapest piece, if worth it."""
    captures = [m for m in board.legal_moves if m.to_square == square and board.is_capture(m)]
    if not captures:
        return 0
    m = min(captures, key=lambda mv: piece_value(board.piece_at(mv.from_square)) or 100)
    gained = _capture_value(board, m) + (VALUES[m.promotion] - 1 if m.promotion else 0)
    board.push(m)
    reply = _best_recapture_gain(board, square)
    board.pop()
    return max(0, gained - reply)


def see(board: chess.Board, move: chess.Move) -> int:
    """Static exchange evaluation: material won by `move` if both sides keep recapturing sensibly."""
    gained = _capture_value(board, move) + (VALUES[move.promotion] - 1 if move.promotion else 0)
    board.push(move)
    reply = _best_recapture_gain(board, move.to_square)
    board.pop()
    return gained - reply


def trapped(board: chess.Board, square: chess.Square) -> bool:
    """True if the piece on `square` (side to move owns it) is attacked and every move of it loses it anyway."""
    p = board.piece_at(square)
    if p is None or p.color != board.turn or p.piece_type in (chess.PAWN, chess.KING):
        return False
    if board.is_check() or not board.is_attacked_by(not p.color, square):
        return False
    for m in board.legal_moves:
        if m.from_square != square:
            continue
        if board.is_capture(m) and see(board, m) >= 0:
            return False
        board.push(m)
        loses = _best_recapture_gain(board, m.to_square) >= 2
        board.pop()
        if not loses:
            return False
    return True


def _with_turn(board: chess.Board, color: chess.Color) -> chess.Board | None:
    """Copy of the board with `color` to move, or None if that would be illegal (other king in check)."""
    b = board.copy(stack=False)
    if b.turn != color:
        b.turn = color
        b.ep_square = None
        if b.was_into_check():
            return None
    return b


@dataclass(frozen=True)
class Threat:
    move: chess.Move
    san: str
    gain: int            # material won (0 for pure mate/check threats)
    mate: bool = False

    def text(self, board_for_names: chess.Board) -> str:
        if self.mate:
            return f"{self.san} (checkmate)"
        target = describe(board_for_names, self.move.to_square)
        return f"{self.san} winning {material_words(self.gain)} ({target})"


def threats(board: chess.Board, by: chess.Color) -> list[Threat]:
    """What `by` could win if it were their move right now (captures that win material, mates in one)."""
    b = _with_turn(board, by)
    if b is None:
        return []
    found: list[Threat] = []
    for m in b.legal_moves:
        san = b.san(m)
        if san.endswith("#"):
            found.append(Threat(m, san, 0, mate=True))
            continue
        if b.is_capture(m):
            g = see(b, m)
            if g > 0:
                found.append(Threat(m, san, g))
    found.sort(key=lambda t: (t.mate, t.gain), reverse=True)
    return found


def hanging(board: chess.Board, color: chess.Color) -> list[tuple[chess.Square, int]]:
    """Pieces of `color` the opponent could win right now: (square, material lost), worst first."""
    worst: dict[chess.Square, int] = {}
    for t in threats(board, not color):
        if not t.mate:
            worst[t.move.to_square] = max(worst.get(t.move.to_square, 0), t.gain)
    return sorted(worst.items(), key=lambda kv: kv[1], reverse=True)


# ---------------------------------------------------------------- structure

@dataclass
class PawnStructure:
    doubled: set[int] = field(default_factory=set)      # files (0-7) with 2+ own pawns
    isolated: set[chess.Square] = field(default_factory=set)
    passed: set[chess.Square] = field(default_factory=set)


def pawn_structure(board: chess.Board, color: chess.Color) -> PawnStructure:
    own = board.pieces(chess.PAWN, color)
    opp = board.pieces(chess.PAWN, not color)
    ps = PawnStructure()
    files = [chess.square_file(s) for s in own]
    for f in set(files):
        if files.count(f) > 1:
            ps.doubled.add(f)
    for s in own:
        f, r = chess.square_file(s), chess.square_rank(s)
        if not any(chess.square_file(o) in (f - 1, f + 1) for o in own):
            ps.isolated.add(s)
        ahead = range(r + 1, 8) if color == chess.WHITE else range(0, r)
        blockers = [o for o in opp if abs(chess.square_file(o) - f) <= 1 and chess.square_rank(o) in ahead]
        if not blockers:
            ps.passed.add(s)
    return ps


def king_shield(board: chess.Board, color: chess.Color) -> int:
    """Own pawns on the three files around the king, one or two ranks in front of it."""
    k = board.king(color)
    if k is None:
        return 0
    kf, kr = chess.square_file(k), chess.square_rank(k)
    step = 1 if color == chess.WHITE else -1
    count = 0
    for f in (kf - 1, kf, kf + 1):
        for d in (1, 2):
            r = kr + step * d
            if 0 <= f < 8 and 0 <= r < 8:
                p = board.piece_at(chess.square(f, r))
                if p and p.piece_type == chess.PAWN and p.color == color:
                    count += 1
                    break
    return count


def king_zone_attacks(board: chess.Board, color: chess.Color) -> int:
    """How many enemy attacks hit the squares around `color`'s king."""
    k = board.king(color)
    if k is None:
        return 0
    zone = chess.SquareSet(chess.BB_KING_ATTACKS[k]) | chess.SquareSet.from_square(k)
    return sum(len(board.attackers(not color, s)) for s in zone)


def undeveloped_minors(board: chess.Board, color: chess.Color) -> int:
    home = [chess.B1, chess.G1, chess.C1, chess.F1] if color == chess.WHITE else [chess.B8, chess.G8, chess.C8, chess.F8]
    return sum(1 for s in home if (p := board.piece_at(s)) and p.color == color
               and p.piece_type in (chess.KNIGHT, chess.BISHOP))


def mobility(board: chess.Board, color: chess.Color) -> int:
    b = _with_turn(board, color)
    return b.legal_moves.count() if b else 0


def has_castled_or_can(board: chess.Board, color: chess.Color) -> tuple[bool, bool]:
    """(king already on a castled square, still has castling rights)"""
    k = board.king(color)
    castled = k in ((chess.G1, chess.C1, chess.B1, chess.H1) if color == chess.WHITE else (chess.G8, chess.C8, chess.B8, chess.H8))
    return castled, board.has_castling_rights(color)


def phase(board: chess.Board, ply: int) -> str:
    """opening / middlegame / endgame (simple version of Lichess's game divider)."""
    pieces = sum(1 for p in board.piece_map().values() if p.piece_type not in (chess.PAWN, chess.KING))
    if pieces <= 6:
        return "endgame"
    if ply <= 20 and pieces > 10:
        return "opening"
    return "middlegame"
