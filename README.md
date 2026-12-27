# ChessTrainingApp

Chess analysis and opening trainer that runs Stockfish 19 (full NNUE, multi-threaded) in the browser. The UI is in English and Russian.

## Status

Milestone 1 (done): analysis board with live Stockfish evaluation, engine settings, PGN/FEN loading, EN/RU UI.

Coming next: accounts, Chess.com import, full-game analysis, profile insights, opening drills.

## Development

Requires Node 22+ and pnpm 10.

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm test
pnpm typecheck
pnpm build      # apps/web/dist
```

`pnpm dev` and `pnpm build` copy the Stockfish WASM files (~200 MB) from `node_modules/stockfish` into `apps/web/public/engine/`. These files are git-ignored.

### Cross-origin isolation

Multi-threaded Stockfish needs `SharedArrayBuffer`. The browser only allows it when the page is served with these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The Vite dev and preview servers already send them. Without them, the app falls back to the single-threaded engine.

## Layout

```
apps/web/         React + Vite frontend
packages/shared/  UCI parsing, eval / win% / accuracy formulas (shared with the future server worker)
```

## License

Copyright (C) 2026 vladi228

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. See [LICENSE](LICENSE).

It bundles [Stockfish](https://github.com/official-stockfish/Stockfish) (via
[stockfish.js](https://github.com/nmrugg/stockfish.js)) and Lichess'
[chessground](https://github.com/lichess-org/chessground), both GPL-3.0.
