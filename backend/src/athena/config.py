"""Settings loaded from athena.toml at the project root."""

from __future__ import annotations

import os
import shutil
import tomllib
from dataclasses import dataclass
from functools import cache
from pathlib import Path


def _find_root() -> Path:
    if env := os.environ.get("ATHENA_ROOT"):
        return Path(env).resolve()
    # backend/src/athena/config.py -> project root is three levels above the package
    return Path(__file__).resolve().parents[3]


@dataclass(frozen=True)
class Settings:
    root: Path
    data_dir: Path
    chesscom_username: str
    stockfish_path: str
    threads: int
    nice: int
    hash_mb: int
    nodes: int
    max_depth: int
    multipv: int

    @property
    def db_path(self) -> Path:
        return self.data_dir / "athena.db"

    @property
    def syzygy_dir(self) -> Path:
        return self.data_dir / "syzygy"

    @property
    def openings_dir(self) -> Path:
        return self.data_dir / "openings"

    @property
    def maia_dir(self) -> Path:
        return self.data_dir / "maia"

    @property
    def elite_dir(self) -> Path:
        return self.data_dir / "elite"

    @property
    def puzzles_file(self) -> Path:
        return self.data_dir / "puzzles" / "lichess_db_puzzle.csv.zst"


@cache
def settings() -> Settings:
    root = _find_root()
    raw: dict = {}
    cfg = root / "athena.toml"
    if cfg.exists():
        raw = tomllib.loads(cfg.read_text())
    player = raw.get("player", {})
    engine = raw.get("engine", {})
    paths = raw.get("paths", {})
    stockfish = os.path.expanduser(engine.get("path", ""))
    if not stockfish or not Path(stockfish).exists():  # unset, or set for another machine: use the one on PATH
        stockfish = shutil.which("stockfish") or "stockfish"
    return Settings(
        root=root,
        data_dir=(root / paths.get("data", "data")).resolve(),
        chesscom_username=player.get("chesscom_username", ""),
        stockfish_path=stockfish,
        threads=int(engine.get("threads", 4)),
        nice=int(engine.get("nice", 10)),
        hash_mb=int(engine.get("hash_mb", 512)),
        nodes=int(engine.get("nodes", 1_500_000)),
        max_depth=int(engine.get("max_depth", 22)),
        multipv=int(engine.get("multipv", 3)),
    )
