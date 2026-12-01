# token-radar-01

Token launch radar for make.fun bounty `token-radar-01`.

Ranks pre-token protocols by implied value (TVL × category multiple taken from the snapshot's live tokens × 7-day growth × age), with a six-step farm plan per row. Wrapped, staked, bridged, CEX and versioned names are excluded from the board.

- `main.ts`: reads the sealed snapshot, writes `board.json`, `data.js`, `dashboard/`, `screenshots/`, `dossier.json`.
- `lib/model.ts`: the model and the gate checks.
- `dashboard/`: static page (board, live tokens, method). No network.

Run locally:

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json

Needs Node.js 22.18+. Standard library only.

License: MIT (see LICENSE).
