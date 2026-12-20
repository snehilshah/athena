# Athena

A chess trainer that runs on your own computer. It reviews your chess.com games and tells you *why* a move was
good or bad, using only facts the engine and the code can check. Nothing is guessed, and no AI writes the
explanations.

![Openings page: the Caro-Kann plan for Black, and how strong players usually go on](docs/screenshot-openings.png)

## What's inside

- **Game review**: your chess.com games, move by move, judged in winning chances, with the reason behind each
  turning point.
- **Explore**: a free board. Play any move and get a live eval plus an explanation ("what if I had played this?").
- **Openings**: your repertoire, built from your games.
  - **Moves**: pick where the moves come from: the engine, masters, strong online players (Elite) or your own games.
  - **Plan**: what each side aims for, and how strong players usually carry on.
  - **Practice**: play the opening against Maia, a human-like opponent around your rating.
- **Endgames**: classic positions (Lucena, Philidor, opposition…) against a perfect opponent, plus your own endgame
  mistakes.
- **Tactics**: puzzles made from your own mistakes, mixed with Lichess puzzles from the openings you play.

## Setup

You need: [uv](https://docs.astral.sh/uv/), [pnpm](https://pnpm.io/), [Stockfish](https://stockfishchess.org/),
[lc0](https://lczero.org/) (for Maia), `zstd` and `aria2c`. With Homebrew:

```sh
brew install uv pnpm stockfish lc0 zstd aria2
```

Then:

```sh
git clone https://github.com/snehilshah/athena && cd athena
./scripts/download.sh                                   # data files, about 1.8 GB (see below)
pnpm --dir frontend install && pnpm --dir frontend build
```

Put your chess.com username in `athena.toml` (`[player] chesscom_username`), and set the engine's threads and
hash to suit your machine. Then:

```sh
./athena doctor   # checks the engine, data files and indexes
./athena elite    # once: indexes the Lichess Elite games (~15 min) for the Elite moves and plans
./athena serve    # opens http://127.0.0.1:8765
```

**Optional:** Lichess now asks for a login to show what players at a given rating play. Create a free token with no
permissions at https://lichess.org/account/oauth/token/create and put it in `athena.local.toml` (git-ignored):

```toml
[lichess]
token = "lip_..."
```

## Data

`scripts/download.sh` fetches everything into `data/`, which is never committed. Big files stay compressed and
are only read.

| What | Size | Used for |
|---|---|---|
| [Syzygy tablebases](https://syzygy-tables.info/) (3-4-5 pieces) | ~940 MB | exact endgame results |
| [Lichess Elite games](https://database.nikonoel.fr/) (6 months, zipped) | ~490 MB | Elite moves, opening plans |
| [Lichess puzzles](https://database.lichess.org/#puzzles) | ~300 MB | Tactics |
| [Maia](https://github.com/CSSLab/maia-chess) 1100–1900 | ~12 MB | human-like opponent |
| [Opening names](https://github.com/lichess-org/chess-openings) | ~0.4 MB | naming positions |

Masters games and cloud evals come from Lichess's free online explorer.

## Command line

```
./athena games              # your recent chess.com games, numbered
./athena review 1           # review game #1: turning points + why
./athena review 1 --all     # also every move with its judgement
./athena review 1 --ply 17  # explain one half-move (17 = White's 9th move)
./athena review game.pgn    # any PGN file (or `-` to paste one, then Ctrl-D)
./athena explain "<FEN>" Nf3
./athena doctor
./athena elite
```

## How to read a review

- **Winning chances (%)** replace the raw eval. +4.5 → +3.8 is still ~85% winning, so it isn't a mistake.
  +0.3 → -0.4 is a real drop.
- **Judgements** come from the winning chances you give away (the same scale as Lichess): under 2% good, under 5%
  playable, 5–10% inaccuracy, 10–15% mistake, over 15% blunder.
- **Only move**: every other move was at least 15% worse.
- **Reasons** are checked facts: the key capture, a fork or trapped piece, a king stuck in the centre,
  pawn-structure damage, an exact tablebase result with 5 pieces or fewer.

## With an AI assistant (optional)

`./athena mcp` is an MCP server, so Claude Code, Codex and others can read your games and ask Athena for checked
engine facts instead of guessing. It talks to the running app on 127.0.0.1 only. For Claude Code, edit the path
in `athena-mcp.json`, then:

```sh
claude --mcp-config athena-mcp.json
```

## Easy on your machine

- **Engine:** Stockfish runs at low priority on 4 threads, with its hash in RAM (set in `athena.toml`).
- **Disk writes:** the only writes go to `data/athena.db` (games and cached evals, a few KB per reviewed game) and
  the small Elite index (~9 MB).

## Layout

```
athena.toml            settings: username, engine threads / hash / work per position
backend/src/athena/
  api.py               HTTP API for the web app
  cli.py               the `athena` command
  engine.py            Stockfish, cached in SQLite
  winprob.py           eval -> winning chances, judgements
  features.py          static facts: material, hanging pieces, threats, forks, traps, pawns, king safety
  explain.py           why a move was good or bad
  review.py            whole-game review, turning points
  openings.py, repertoire.py, plans.py, explorer.py, elite.py, maia.py   the Openings page
  endgames.py, tablebase.py                                                the Endgames page
  tactics.py                                                               the Tactics page
  chesscom.py          chess.com public API import
  mcp_server.py        MCP server for AI assistants
frontend/              React + Tailwind + shadcn/ui, chessground board, Gruvbox colours
scripts/download.sh    fetches the data files
```

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). The *figurine* piece set in `frontend/src/assets/pieces/figurine` is
original artwork under the same license. Stockfish, Maia and the cburnett pieces are GPL, and the Lichess
databases are CC0.
