# Athena

A local chess-learning tool. It tells you *why* a move was good or bad, using only facts the engine and code can verify.

## Daily use

Run from `backend/` (or put `uv run --project ~/projects/athena/backend athena` in an alias):

```
uv run athena games            # your recent chess.com games, numbered
uv run athena review 1         # review game #1: turning points + why
uv run athena review 1 --all   # also every move with its judgement
uv run athena review 1 --ply 17  # explain just one half-move (17 = White's 9th move)
uv run athena review game.pgn  # any PGN file   (or `-` to paste a PGN, then Ctrl-D)
uv run athena explain "<FEN>" Nf3   # explain one move in any position
uv run athena doctor           # check engine, tablebases, data files
```

## How to read a review

- **Winning chances (%)** replace raw eval. +4.5 → +3.8 is still ~85% winning, so it's not a mistake. +0.3 → -0.4 is a real drop.
- **Judgements** come from the winning chances you give away (same scale as Lichess):
  under 2% good, under 5% playable, 5–10% inaccuracy, 10–15% mistake, over 15% blunder.
- **Only move**: every alternative was at least 15% worse. Finding these is how games are saved.
- **Reasons** are checked facts: the key capture, a fork or trapped piece, a king stuck in the centre,
  pawn-structure damage, an exact tablebase result in endgames with 5 or fewer pieces.
- **Eval moved after the best move**: the engine just sees more one move later. It was not your fault.

## Layout

```
athena.toml          settings (username, engine threads/hash/work per position)
data/                downloaded data + athena.db (games, cached evals). Not in git.
backend/src/athena/
  winprob.py         eval -> winning chances, judgements
  engine.py          Stockfish wrapper with SQLite cache
  features.py        static facts: material, hanging pieces, threats, forks, traps, pawns, king safety
  explain.py         why a move was good/bad (compares before/after and the engine lines)
  review.py          whole-game review, turning points
  tablebase.py       exact endgame results (Syzygy, 5 pieces or fewer)
  openings.py        opening names by position
  chesscom.py        chess.com public API import
  cli.py             the `athena` command
```

## SSD notes

Stockfish's hash lives in RAM (512 MB, set in `athena.toml`). Tablebases and game files are read-only.
The only writes go to `data/athena.db`: a few KB per reviewed game, so a reviewed game re-opens instantly.
