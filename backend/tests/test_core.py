"""Core tests. Engine-backed tests are skipped if Stockfish isn't installed."""

import shutil

import chess
import pytest

from athena import features as F
from athena import tablebase as tb
from athena.winprob import Judgement, format_cp, judge, win_percent_from_cp

from athena.config import settings

needs_engine = pytest.mark.skipif(shutil.which(settings().stockfish_path) is None, reason="stockfish not installed")


def test_win_percent_shape():
    assert win_percent_from_cp(0) == pytest.approx(50)
    assert win_percent_from_cp(300) > 75
    assert win_percent_from_cp(-300) < 25
    assert win_percent_from_cp(100_000 - 3) == 100
    # +4.5 -> +3.8 barely matters; +0.3 -> -0.4 matters more
    assert win_percent_from_cp(450) - win_percent_from_cp(380) < win_percent_from_cp(30) - win_percent_from_cp(-40)


def test_judge_thresholds():
    assert judge(0, True) == Judgement.BEST
    assert judge(3, False) == Judgement.OK
    assert judge(7, False) == Judgement.INACCURACY
    assert judge(12, False) == Judgement.MISTAKE
    assert judge(30, False) == Judgement.BLUNDER


def test_format_cp():
    assert format_cp(130) == "+1.3"
    assert format_cp(19980) == "+TB" and format_cp(-19980) == "-TB"
    assert format_cp(100_000 - 3) == "#3"
    assert format_cp(-(100_000 - 2)) == "#-2"


def test_see_defended_vs_hanging():
    # Black knight on d5 defended by e6 pawn: Qxd5 loses the queen for a knight
    b = chess.Board("4k3/8/4p3/3n4/8/8/8/3QK3 w - - 0 1")
    assert F.see(b, chess.Move.from_uci("d1d5")) == 3 - 9
    # undefended knight: free piece
    b = chess.Board("4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1")
    assert F.see(b, chess.Move.from_uci("d1d5")) == 3


def test_hanging_and_threats():
    b = chess.Board("4k3/8/8/3n4/8/8/8/3QK3 b - - 0 1")
    assert dict(F.hanging(b, chess.BLACK)).get(chess.D5) == 3
    assert any(t.move == chess.Move.from_uci("d1d5") for t in F.threats(b, chess.WHITE))


def test_trapped_queen():
    # Queen on f3 attacked by a bishop on g4, every escape square covered
    b = chess.Board("rn1qkbnr/5p2/2pp2p1/1p2p2p/p2PP1b1/4BQN1/PPP2PPP/RN2KB1R w KQkq - 1 10")
    assert F.trapped(b, chess.F3)


def test_pawn_structure():
    b = chess.Board("4k3/8/8/8/8/2P5/2P4P/4K3 w - - 0 1")
    ps = F.pawn_structure(b, chess.WHITE)
    assert 2 in ps.doubled
    assert chess.H2 in ps.isolated
    assert chess.H2 in ps.passed


@pytest.mark.skipif(tb.wdl(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1")) is None, reason="no tablebases")
def test_tablebase_only_move():
    b = chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1")
    assert tb.wdl(b) == 2
    results = tb.move_results(b)
    assert all(r <= 2 for r in results.values())
    # stalemating/hanging the rook draws: Rxx with king next to it would lose the rook
    assert tb.result_after(b, chess.Move.from_uci("a1a5")) in (0, 2)


@needs_engine
def test_explain_finds_trapped_queen():
    from athena.engine import Engine
    from athena.explain import explain

    b = chess.Board("rnbqkbnr/5p2/2pp2p1/1p2p2p/p3P3/3PBQN1/PPP2PPP/RN2KB1R w KQkq - 0 9")
    mv = b.parse_san("d4")
    with Engine() as e:
        before = e.analyse(b, nodes=300_000)
        after_b = b.copy()
        after_b.push(mv)
        after = e.analyse(after_b, nodes=300_000)
    exp = explain(b, mv, before, after, ply=17)
    assert exp.judgement.is_error
    assert any("queen" in r for r in exp.reasons)


@needs_engine
def test_best_move_never_judged_as_error():
    from athena.engine import Engine
    from athena.explain import explain

    b = chess.Board()
    with Engine() as e:
        before = e.analyse(b, nodes=200_000)
        mv = before[0].move
        after_b = b.copy()
        after_b.push(mv)
        after = e.analyse(after_b, nodes=200_000)
    exp = explain(b, mv, before, after, ply=1)
    assert exp.judgement == Judgement.BEST and exp.loss == 0


@pytest.mark.skipif(tb.wdl(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1")) is None, reason="no tablebases")
def test_endgame_lessons_match_tablebase():
    """Every lesson's goal must be exactly what the tablebase says for the side you play."""
    from athena.endgames import LESSONS

    for l in LESSONS:
        b = chess.Board(l.fen)
        w = tb.wdl(b)
        you = chess.WHITE if l.you == "white" else chess.BLACK
        mine = w if b.turn == you else -w
        expected = 2 if l.goal == "win" else 0
        assert mine == expected, f"{l.id}: tablebase says {mine}, lesson expects {expected}"


@pytest.mark.skipif(tb.wdl(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1")) is None, reason="no tablebases")
def test_endgame_only_move_grading():
    from athena.endgames import grade

    b = chess.Board("8/4k3/8/4PK2/8/8/8/8 b - - 0 1")
    good = grade(b, b.parse_san("Kf7"))
    bad = grade(b, b.parse_san("Kd7"))
    assert good["kept"] and good["only_move"]
    assert not bad["kept"] and bad["after"] == "loss" and bad["keepers"] == ["Kf7"]


@pytest.mark.skipif(tb.wdl(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1")) is None, reason="no tablebases")
def test_endgame_opponent_is_deterministic_and_never_gifts_material():
    """In a drawn lesson the opponent must play the most testing move, the same one every time,
    and never hand over its pawn while it has other moves."""
    import random

    from athena.endgames import best_reply

    rng = random.Random(7)
    for _ in range(60):
        b = chess.Board("8/4k3/8/4PK2/8/8/8/8 b - - 0 1")
        for _ in range(8):
            keep = [m for m, r in tb.move_results(b).items() if r >= 0]
            if not keep or b.is_game_over():
                break
            b.push(rng.choice(keep))
            if b.is_game_over():
                break
            first, second = best_reply(b), best_reply(b)
            assert first == second
            b.push(first)
            assert b.pieces(chess.PAWN, chess.WHITE), "opponent gave away its pawn"


def test_recapture_is_not_winning_material():
    from athena.explain import what_move_does
    b = chess.Board()
    for m in "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6".split():
        b.push_san(m)
    said = " ".join(what_move_does(b, b.parse_san("dxc6"), chess.BLACK))
    assert "Takes back" in said and "nets" not in said


def test_fork_and_mate_are_named():
    from athena.explain import what_move_does
    b = chess.Board("8/2kN2b1/p2p1pP1/1p1Ppn2/8/2P5/PPK5/5R2 b - - 8 39")
    assert "fork" in what_move_does(b, b.parse_san("Ne3+"), chess.BLACK)[0].lower()
    b = chess.Board("4k3/8/8/3r1q2/8/8/8/3NK3 w - - 0 1")
    assert "fork" in what_move_does(b, b.parse_san("Ne3"), chess.WHITE)[0].lower()
    b = chess.Board("Rr3k2/5ppp/8/2nN4/8/1pP5/1P4PP/2K5 w - - 6 30")
    assert what_move_does(b, b.parse_san("Rxb8#"), chess.WHITE) == ["Rxb8# is checkmate!"]


def test_lichess_puzzle_colour_and_family_matching():
    from athena.tactics import _norm
    assert _norm("Van't Kruijs Opening") == _norm("Vant Kruijs Opening")
    assert _norm("Queen's Pawn Game") == _norm("Queens_Pawn_Game".replace("_", " "))


def test_ai_brief_hides_answers_during_exercises():
    from athena.ai import brief_markdown
    facts = {"fen": chess.STARTING_FEN, "moves": None, "opening": None, "game_over": None, "tablebase": None,
             "lines": [{"eval": "+0.3", "line": "1.e4 e5"}],
             "last_move": {"san": "a3", "color": "white", "judgement": "inaccuracy", "win_before": 55, "win_after": 50,
                           "best": "e4", "headline": "", "reasons": ["What e4 does: centre"], "punish_reasons": [],
                           "refutation": "1...e5"}}
    open_md = brief_markdown({"page": "explore"}, facts)
    hidden = brief_markdown({"page": "tactics", "spoiler_free": True}, facts)
    assert "best was **e4**" in open_md and "1.e4 e5" in open_md
    assert "best was" not in hidden and "1.e4 e5" not in hidden and "What e4 does" not in hidden
    assert "don't name the answer" in hidden
    assert "Athena's tools" in brief_markdown({"page": "x"}, facts, tools=True)
    assert "Athena's tools" not in open_md


def test_endgame_fastest_ties_and_mate_counts():
    """Moves that win exactly as fast as the best one are all 'fastest'; a slower win says by how much."""
    import chess
    from athena import endgames
    b = chess.Board("8/3k4/8/R7/4K3/8/8/8 w - - 0 1")
    g = endgames.grade(b, chess.Move.from_uci("e4d5"))
    assert g["fastest"] and "Kd5" in g["fastest_sans"]
    slow = endgames.grade(b, chess.Move.from_uci("e4f4"))
    assert slow["kept"] and not slow["fastest"]
    assert slow["best_mate_in"] < slow["mate_in"]
    assert slow["line_fastest"][0]["san"] in slow["fastest_sans"]


def test_opening_plans_pick_most_specific_name():
    from athena import plans
    assert plans.plan_for("Caro-Kann Defense: Advance Variation, Short Variation")[0] == "Caro-Kann Defense: Advance Variation"
    assert plans.plan_for("Queen's Pawn Game: London System")[0] == "London System"
    assert plans.plan_for("King's Gambit Accepted: Fischer Defense")[0] == "King's Gambit"
    assert plans.plan_for("Mieses Opening") is None
    for name, (w, b) in plans.PLANS.items():
        assert w and b, name
        assert all(len(t) <= 90 for t in w + b), name  # short lines only


def test_elite_index_counts_positions_across_move_orders(tmp_path, monkeypatch):
    import zipfile
    from athena import elite
    pgn = "".join(f'[Event "x"]\n[Result "{r}"]\n\n{moves} {r}\n\n' for r, moves in [
        ("1-0", "1. d4 Nf6 2. c4 e6 3. Nc3"), ("0-1", "1. c4 e6 2. d4 Nf6 3. Nc3"), ("1/2-1/2", "1. d4 Nf6 2. c4 e6 3. Nf3"),
    ])
    d = tmp_path / "elite"
    d.mkdir()
    with zipfile.ZipFile(d / "lichess_elite_2025-01.zip", "w") as z:
        z.writestr("lichess_elite_2025-01.pgn", pgn)
    monkeypatch.setattr(elite, "settings", lambda: type("S", (), {"elite_dir": d, "data_dir": tmp_path})())
    monkeypatch.setattr(elite, "MIN_GAMES", 1)
    assert elite.build(progress=lambda m: None)["games"] == 3
    b = chess.Board()
    for san in ["d4", "Nf6", "c4", "e6"]:
        b.push_san(san)
    ms = {m["san"]: m for m in elite.moves(b)}  # reached by both move orders
    assert ms["Nc3"]["games"] == 2 and ms["Nf3"]["games"] == 1
    assert ms["Nc3"]["score"] == 50.0  # one White win, one loss
    assert [m.uci() for m in elite.main_line(chess.Board(), min_games=1)][:1] == ["d2d4"]
