#!/usr/bin/env bash
set -euo pipefail

echo "Preparing offline dataset manifest in data/external ..."
python3 data/download_datasets.py --data-dir data/external

if [ "${FETCH_WORLDPOP:-0}" = "1" ]; then
  python3 data/download_datasets.py --data-dir data/external --fetch-worldpop
fi

echo "Bundled offline sample region verified at data/sample_coastal_corridor/"
