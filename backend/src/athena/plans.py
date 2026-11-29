"""Opening plans: what each side is aiming for, in a few plain words (hand-written, per opening family).

Picked by the opening's name, most specific part first ("Caro-Kann Defense: Advance Variation" before
"Caro-Kann Defense"), so a variation can have its own plan and everything else falls back to the family.
"""

from __future__ import annotations

# name -> (White's ideas, Black's ideas). Short lines; moves in SAN so the app can draw piece icons.
PLANS: dict[str, tuple[list[str], list[str]]] = {
    # ---- 1.e4 e5
    "Italian Game": (
        ["Bc4 aims at f7, the weakest square near Black's king.",
         "Build the centre with c3 and d4, or play slowly with d3.",
         "Castle, then Re1 and bring the b1 knight round to g3."],
        ["Develop with …Bc5 or …Nf6, then castle.",
         "Fight for the centre with …d6 or …d5.",
         "Watch f7 until you have castled."]),
    "Two Knights Defense": (
        ["Ng5 attacks f7 at once; only go for it if you know the lines.",
         "The calm way: d3, c3 and castle."],
        ["…Nf6 counter-attacks e4 instead of defending.",
         "If Ng5 comes, answer …d5 and develop fast; a pawn for quick play is fine."]),
    "Ruy Lopez": (
        ["Bb5 puts pressure on the knight that guards e5.",
         "Castle, Re1, then c3 and d4 for a big centre."],
        ["Ask the bishop with …a6 and …b5.",
         "Hold e5 with …d6, or hit e4 with …Nf6."]),
    "Ruy Lopez: Berlin Defense": (
        ["Castle, then go for d4 or keep it slow with d3."],
        ["…Nf6 hits e4 straight away.",
         "Very solid: an early queen trade is fine for you."]),
    "Scotch Game": (
        ["Open the centre at once with d4.",
         "Develop quickly and use the open lines."],
        ["Take on d4, then develop with …Bc5 or …Nf6.",
         "Hit the centre knight and castle fast."]),
    "Vienna Game": (
        ["Nc3 first, then f4 to attack e5 — or Bc4 aiming at f7.",
         "Once the f-file opens, attack on the kingside."],
        ["…Nf6 and …d5 hit back in the centre.",
         "…Bc5 aims at White's king; castle soon."]),
    "Vienna Gambit": (
        ["f4 gives a pawn to open the f-file.",
         "Develop fast and aim everything at f7."],
        ["Strike back in the centre with …d5.",
         "Don't grab more material; develop."]),
    "King's Gambit": (
        ["Give the f-pawn to open the f-file and take the centre with d4.",
         "Develop fast, castle, aim at f7."],
        ["Take the pawn and keep it with …g5, or give it back with …d5.",
         "Don't fall behind in development."]),
    "Bishop's Opening": (
        ["Bc4 aims at f7; keep options for f4 or d3 and Nf3.",
         "Castle and play d4 when ready."],
        ["…Nf6 hits e4; …c6 and …d5 take the centre.",
         "Develop and castle before grabbing anything."]),
    "Center Game": (
        ["After Qxd4 the queen moves again (Qe3); develop fast, castle queenside.",
         "Attack on the kingside with your pawns."],
        ["Gain time on the queen with …Nc6.",
         "Develop quickly; …Nf6, …Be7/…Bb4, castle, then …d5."]),
    "Four Knights Game": (
        ["Develop, castle, then d4 or Bb5 pressure."],
        ["Copy White's setup and castle; it's very solid."]),
    "Petrov's Defense": (
        ["Don't copy-grab e5 blindly: after Nxe5, play d4 and Bd3."],
        ["Hit e4 with …Nf6 instead of defending e5.",
         "After Nxe5, play …d6 first, then take on e4."]),
    "Philidor Defense": (
        ["Grab space with d4, develop, castle.",
         "Black is a bit passive: aim for f4 or an attack."],
        ["Hold e5 with …d6, …Nf6, …Be7, castle.",
         "Solid but cramped: free yourself with …c6 and …d5 later."]),
    "King's Pawn Game": (
        ["Take the centre (d4), develop knights and bishops, castle."],
        ["Match the centre (…e5 or …d5), develop, castle."]),
    # ---- 1.e4, other replies
    "Sicilian Defense": (
        ["Open the centre with Nf3 and d4.",
         "Attack on the kingside: Black's king often castles there."],
        ["…c5 fights for d4 from the side.",
         "Counter on the queenside: …a6, …b5 and the half-open c-file."]),
    "Sicilian Defense: Alapin Variation": (
        ["c3 then d4 for a full pawn centre."],
        ["Hit back at once with …d5 or …Nf6."]),
    "French Defense": (
        ["Big centre; often push e5 to grab space.",
         "Attack on the kingside."],
        ["…e6 and …d5 make a strong centre.",
         "Attack the pawn chain with …c5 and …f6.",
         "Your c8 bishop is stuck: trade it (…b6, …Ba6) or free it later."]),
    "French Defense: Advance Variation": (
        ["Pawn on e5 cramps Black; back it with c3, Nf3, Bd3.",
         "Hold d4 against …c5, …Nc6 and …Qb6."],
        ["Hit d4 with …c5, …Nc6 and …Qb6.",
         "Later …f6 attacks the head of the chain."]),
    "Caro-Kann Defense": (
        ["Take the centre with e4 and d4.",
         "In the Advance (e5), gain space and attack on the kingside."],
        ["…c6 backs up …d5: a rock-solid centre.",
         "Get the c8 bishop out (…Bf5 or …Bg4) before …e6.",
         "Later free your game with …c5 or …e5."]),
    "Caro-Kann Defense: Advance Variation": (
        ["e5 cramps Black; add Nf3, Be2, c3 and castle.",
         "Chase the f5 bishop with h4 or g4 if Black is slow."],
        ["Bishop out to f5 first, then …e6.",
         "Strike the chain with …c5; knights to c6 and e7."]),
    "Caro-Kann Defense: Exchange Variation": (
        ["Bd3 and c3; aim at the kingside (Bf4, Qc2 or Qb3)."],
        ["…Nc6, …Bg4 or …Bf5, then …e6; play on the queenside."]),
    "Caro-Kann Defense: Two Knights Attack": (
        ["Quick development; Ng5 and Qe2 tricks against careless moves."],
        ["…Bg4 pins the knight; …e6 and a solid centre."]),
    "Scandinavian Defense": (
        ["Gain time by hitting the queen with Nc3.",
         "Take the centre with d4, develop, castle."],
        ["Queen to a5 or d6, then …Nf6, …Bf5 or …Bg4, …c6.",
         "Solid like a Caro-Kann; don't move the queen too often."]),
    "Alekhine Defense": (
        ["Chase the knight and grab space with e5, d4, c4.",
         "Keep the big centre well protected."],
        ["Lure White's pawns forward, then attack them with …d6.",
         "Your knights find good squares later."]),
    "Pirc Defense": (
        ["Build a big centre: e4, d4, and maybe f4.",
         "Attack with Be3, Qd2 and Bh6."],
        ["Let White take the centre, then hit it with …e5 or …c5.",
         "Fianchetto: …g6, …Bg7, castle."]),
    "Modern Defense": (
        ["Big centre (e4, d4, c4 or f4); develop and castle."],
        ["…g6 and …Bg7 first; hit the centre later with …c5 or …e5."]),
    "Nimzowitsch Defense": (
        ["Take the centre with d4 and grab space."],
        ["…Nc6 hits d4; follow with …d5 or …e5."]),
    "Owen Defense": (
        ["Big centre; Bd3 blocks the b7 bishop's line."],
        ["…b6 and …Bb7 aim at e4; hit the centre with …e6 and …c5."]),
    # ---- 1.d4
    "Queen's Pawn Game": (
        ["Control the centre with d4 and c4 or e4.",
         "Develop knights before bishops, castle."],
        ["Challenge the centre with …d5 or …Nf6.",
         "Develop and castle; hit back with …c5 or …e5."]),
    "London System": (
        ["Same setup every game: d4, Bf4, e3, Nf3, c3, Bd3, Nbd2.",
         "Castle short, then Ne5 or e4, or attack with h4."],
        ["Hit the centre with …c5.",
         "…Qb6 attacks b2.",
         "Trade off the strong f4 bishop with …Bd6 or …Nh5."]),
    "Colle System": (
        ["Quiet setup: d4, Nf3, e3, Bd3, c3, Nbd2, castle.",
         "Then push e4 to open the centre."],
        ["Develop freely; …c5 and …Bd6 or …Bg4."]),
    "Queen's Gambit": (
        ["c4 tempts the d5 pawn away from the centre.",
         "Develop Nc3, Bg5 or Bf4, e3; castle."],
        ["Hold d5 with …e6 (Declined) or …c6 (Slav).",
         "Free your game later with …c5 or …e5."]),
    "Queen's Gambit Accepted": (
        ["Win the pawn back with e3 and Bxc4.",
         "Use your centre: push e4 when you can."],
        ["Take on c4, then play …Nf6, …e6 and …c5.",
         "Don't try to keep the extra pawn."]),
    "Queen's Gambit Declined": (
        ["Pin with Bg5; later a minority attack with b4 and b5.",
         "Develop and castle; pressure on the c-file."],
        ["Solid: …e6, …Nf6, …Be7, castle.",
         "Free your game with …c5, or …dxc4 and …e5."]),
    "Slav Defense": (
        ["Nc3, Nf3, e3; aim for e4."],
        ["…c6 holds d5 and keeps the c8 bishop free.",
         "Bishop out to f5 or g4 before …e6."]),
    "Semi-Slav Defense": (
        ["Develop and castle; e4 is the key push."],
        ["…c6 and …e6: a solid wall.",
         "Free your game with …dxc4 and …b5, or …e5."]),
    "Tarrasch Defense": (
        ["Aim at Black's isolated d5 pawn: g3, Bg2, pressure."],
        ["Active pieces for the weak d-pawn; quick development."]),
    "Indian Defense": (
        ["Take the centre with c4 and Nc3 or Nf3."],
        ["…Nf6 controls e4; choose …g6, …e6 or …c5 next."]),
    "King's Indian Defense": (
        ["Take the whole centre: c4, d4, e4.",
         "Attack on the queenside with c5."],
        ["Fianchetto and castle, then …e5 or …c5.",
         "Attack White's king with …f5."]),
    "Nimzo-Indian Defense": (
        ["Keep the bishop pair; Qc2 or e3 then Bd3."],
        ["…Bb4 pins the c3 knight to stop e4.",
         "Happy to give the bishop to damage White's pawns."]),
    "Queen's Indian Defense": (
        ["g3 and Bg2 fight the long diagonal."],
        ["…b6 and …Bb7 control e4.",
         "Solid: castle, then …d5 or …c5."]),
    "Bogo-Indian Defense": (
        ["Block the check with Bd2 or Nbd2; develop and castle."],
        ["…Bb4+ for easy development; trade bishops and stay solid."]),
    "Grünfeld Defense": (
        ["Take the full centre with e4 and defend it."],
        ["…d5 then …dxc4/…Nxc3: let White have the centre and attack it.",
         "…Bg7 and …c5 hit d4."]),
    "Benoni Defense": (
        ["Space with d5; push e4 and e5 in the centre."],
        ["Queenside majority: …a6 and …b5.",
         "…g6 and …Bg7 aim down the long diagonal."]),
    "Benko Gambit": (
        ["Take the pawn and hold it; keep the king safe."],
        ["A pawn for open a- and b-files: rooks there.",
         "…g6 and …Bg7 add pressure on the queenside."]),
    "Dutch Defense": (
        ["g3 and Bg2; aim for e4 to break Black's grip."],
        ["…f5 controls e4.",
         "Attack on the kingside, often with …Qe8-h5."]),
    "Dutch Defense: Stonewall Variation": (
        ["Go for the e5 hole: Ne5, then pressure."],
        ["…d5, …e6, …f5, …c6: a wall; attack on the kingside."]),
    "Catalan Opening": (
        ["g3 and Bg2 press on b7 and the long diagonal."],
        ["Take on c4 and hold the pawn with …b5, or keep it solid."]),
    "Blackmar-Diemer Gambit": (
        ["Give a pawn for quick development and the f-file."],
        ["Take it, develop fast, give it back if needed."]),
    "Trompowsky Attack": (
        ["Bg5 at once; trade on f6 to damage Black's pawns."],
        ["…Ne4 or …e6; hit the centre with …c5 or …d5."]),
    "Richter-Veresov Attack": (
        ["Nc3 and Bg5, then e4 and castle queenside."],
        ["…d5 and …Nbd7; hit back with …c5."]),
    # ---- flank openings
    "English Opening": (
        ["c4 controls d5 from the side.",
         "g3 and Bg2, then play on the queenside."],
        ["Take the centre with …e5 or …d5.",
         "Develop and castle; the game stays calm."]),
    "Réti Opening": (
        ["Nf3 and c4: attack the centre from the side; g3 and Bg2."],
        ["Take the centre with …d5; keep it solid."]),
    "Zukertort Opening": (
        ["Nf3 keeps options: d4, c4 or g3."],
        ["Take the centre with …d5 or …Nf6."]),
    "King's Indian Attack": (
        ["Nf3, g3, Bg2, O-O, d3, e4: one setup for everything.",
         "Then e5 and an attack on the kingside."],
        ["Grab space in the centre; play on the queenside."]),
    "Bird Opening": (
        ["f4 controls e5; Nf3, e3, b3 and Bb2."],
        ["…d5 and …g6, or From's Gambit …e5."]),
    "Nimzo-Larsen Attack": (
        ["b3 and Bb2 aim down the long diagonal."],
        ["Take the centre with …e5 or …d5; block the diagonal."]),
    "Hungarian Opening": (
        ["g3 and Bg2 aim at the long diagonal."],
        ["Take the centre with …e5 and …d5."]),
    "Van't Kruijs Opening": (
        ["e3 is quiet: follow up with d4 or c4."],
        ["Take the centre with …e5 and …d5."]),
    "Polish Opening": (
        ["b4 grabs space on the queenside; Bb2 next."],
        ["Hit the b4 pawn with …e5 and …Bxb4, or take the centre."]),
    "Grob Opening": (
        ["g4 and Bg2 aim at b7; risky for your king."],
        ["Take the centre with …d5 and …e5; hit g4."]),
}


def _parts(name: str) -> list[str]:
    """'A: B, C' -> ['A: B, C', 'A: B', 'A'] plus each variation part on its own ('B', 'C')."""
    fam, _, rest = name.partition(":")
    out = []
    if rest:
        vs = [v.strip() for v in rest.split(",")]
        for i in range(len(vs), 0, -1):
            out.append(f"{fam}: {', '.join(vs[:i])}")
        out += [v for v in reversed(vs)]  # "Indian Defense: London System" -> "London System"
    out.append(fam.strip())
    return out


def plan_for(name: str | None) -> tuple[str, list[str], list[str]] | None:
    """(the name the plan is for, White's ideas, Black's ideas), or None if we have nothing written."""
    if not name:
        return None
    for part in _parts(name):
        if part in PLANS:
            w, b = PLANS[part]
            return part, w, b
        for key in PLANS:  # "Vienna Gambit, with Max Lange Defense" -> "Vienna Gambit"
            if part.startswith(key + ",") or part.startswith(key + " Accepted") or part.startswith(key + " Declined"):
                w, b = PLANS[key]
                return key, w, b
    return None
