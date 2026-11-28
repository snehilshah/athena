#!/usr/bin/env bash
# Downloads all external data Athena needs. Safe to re-run: aria2c -c resumes / skips finished files.
set -euo pipefail

DATA="$(cd "$(dirname "$0")/.." && pwd)/data"
mkdir -p "$DATA"/{syzygy,maia,elite,puzzles,openings}
cd "$DATA"

echo "==> Tablebases: 3-4-5 piece Syzygy (~984 MB, 290 files)"
curl -fsS https://tablebase.lichess.ovh/tables/standard/download.txt \
  | grep -E '/3-4-5-(wdl|dtz)/' > syzygy/urls.txt
aria2c -i syzygy/urls.txt -d syzygy -j 8 -c --console-log-level=warn

echo "==> Maia models 1100-1900 (~11 MB total)"
for r in 1100 1200 1300 1400 1500 1600 1700 1800 1900; do
  echo "https://github.com/CSSLab/maia-chess/releases/download/v1.0/maia-$r.pb.gz"
done > maia/urls.txt
aria2c -i maia/urls.txt -d maia -c --console-log-level=warn

echo "==> Lichess puzzles (~310 MB, kept compressed)"
aria2c -d puzzles -c --console-log-level=warn https://database.lichess.org/lichess_db_puzzle.csv.zst

echo "==> Opening names (~400 KB)"
for f in a b c d e; do
  echo "https://raw.githubusercontent.com/lichess-org/chess-openings/master/$f.tsv"
done > openings/urls.txt
aria2c -i openings/urls.txt -d openings -c --console-log-level=warn

echo "==> Lichess Elite games, latest 6 months available (~490 MB, kept zipped)"
for m in 2025-06 2025-07 2025-08 2025-09 2025-10 2025-11; do
  echo "https://database.nikonoel.fr/lichess_elite_$m.zip"
done > elite/urls.txt
aria2c -i elite/urls.txt -d elite -j 3 -c --console-log-level=warn

echo "==> Verify"
echo "rtbw files: $(ls syzygy/*.rtbw | wc -l) (expect 145)"
echo "rtbz files: $(ls syzygy/*.rtbz | wc -l) (expect 145)"
echo "maia files: $(ls maia/*.pb.gz | wc -l) (expect 9)"
echo "elite zips: $(ls elite/*.zip | wc -l) (expect 6)"
du -sh "$DATA"/*
