# ChessTrainingApp

Chess analysis and opening trainer that runs Stockfish 19 (full NNUE, multi-threaded) in the browser. The UI is in English and Russian.

## Status

- Step 1 (done): analysis board with live Stockfish evaluation, engine settings, PGN/FEN loading, EN/RU UI.
- Step 2 (done): API with Postgres, invite-only accounts (username + password), settings, admin page.
- Step 3 (done): Chess.com import, game review, opening names and book moves.
  - **Import**: one button fetches your whole Chess.com history through the public API (no Chess.com account needed). Finished months are stored and never fetched again, so later presses only fetch new games. The API also fetches new games of every user with a Chess.com username by itself, every 10 minutes (`AUTO_IMPORT_MINUTES`, 0 turns it off), and when you open My games or Stats more than 5 minutes after the last fetch. If Chess.com answers "too many requests", the automatic import skips a round.
  - **Review**: Stockfish evaluates every position in the browser with the two best lines, to a depth you choose (default 18: about 25 s for a 40-move game on an 8-core laptop). Each move is then classified as book, brilliant (a sound sacrifice), great (the only good move), best, excellent, good, inaccuracy, mistake, miss (not punishing the opponent's error) or blunder. Accuracy and the move thresholds follow [WintrChess](https://github.com/WintrCat/wintrchess): expected points from the evaluation (the same curve as the eval bar), a per-move accuracy, and the plain mean per player. Positions that Lichess's cloud database has (most openings, analysed at depth 40+) take its evaluation; the rest run on up to 4 engines side by side (short searches gain little from more threads), with the move history so repetitions count. Positions around big drops are searched again, deeper, and a refuted engine move is checked against the best alternative, so a quick search that misses a tactic doesn't mislabel moves.
  - **Openings**: names are shown on the games list, the review page and the analysis board, from the [Lichess opening dataset](packages/shared/data/openings/README.md).
  - **Any game**: the analysis board loads games of any Chess.com or Lichess player (or a Lichess game link), and "Review this game" reviews whatever is on the board, without an account. These reviews are computed and cached in the browser.
  - **Opening explorer**: the analysis board shows how often each move is played and how those games ended, from the Lichess opening explorer, next to the engine evaluation. The Masters database works as is. The Lichess players database needs `LICHESS_TOKEN` on the API: a Lichess personal token with no scopes.
  - **Server engines** (optional): `apps/engine` runs native Stockfish 19 (about twice as fast as the WASM build). When the API knows it (`ENGINE_HOST`), reviews of logged-in users send positions to the server's engines and the browser's at the same time; if the server's engines fail, the browser finishes alone. Stockfish processes start only when a review sends work and stop after a minute without any, so an idle engine pod uses no CPU.
- Training (done): a Training page with four trainers. Progress is stored per account with spaced repetition (a simple SM-2: what you get wrong comes back in minutes, what you know comes back after 1, 3, 8… days).
  - **Openings**: pick any opening or variation from the Lichess opening dataset and a side. You play your side's moves; the trainer plays the other side through every named line of it, new lines shortest first. A wrong move shows the right one; another book move is accepted as "also theory". The analysis board links to it ("Train").
  - **Traps**: 21 classic opening traps (Légal's mate, Elephant trap, Fishing Pole, …) with explanations in English and Russian. Learn mode steps through the line, practice mode has you set the trap. Every line was checked with Stockfish: the marked move is the real blunder and the end is winning.
  - **Puzzles**: tactics from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0), filtered by opening, near your puzzle rating (Elo, only the first try counts). Import them with `cli import-puzzles` (below).
  - **My mistakes**: positions from your reviewed games where you made a mistake, blunder or miss. Find a better move; a move other than the engine's choice counts if Stockfish (in the browser) finds it nearly as good.
  - **Opening pages**: each opening has a page with a board to try its lines on (book moves and where they lead), its main ideas (for the popular openings), the traps that happen in it, its puzzles and its variations.
- Stats (done): reviews of many games, and stats over all of them.
  - **Review all**: "Review all in this browser" on My games and Stats reviews your rated games one after another, newest first. On the server (with `ENGINE_HOST`), a background worker in the API also reviews the rated games of users an admin turned it on for (Admin page; admins have it on from the start), newest first and new games as soon as they're fetched, whenever nobody else uses the engines (`REVIEW_WORKER`, depth `REVIEW_WORKER_DEPTH`, default 18), and always leaves one engine slot free for people. Games are claimed one at a time, so the two never review the same game, and the server never overwrites a review. Both use the same review code (`packages/shared/src/reviewSearch.ts`).
  - **Saved reviews on the analysis board**: Chess.com games loaded on the analysis board that are imported games of yours are marked when reviewed, and "Review" opens the saved review (or reviews and saves it) instead of reviewing it again in the browser.
  - **Stats page**: over your rated games, for a time control and a period: score, accuracy and mistakes per game; accuracy and rating over time; results per time control; accuracy and errors by game phase (opening, middlegame, endgame, divided as Lichess does) and under time pressure; how games end; winning positions (+3) that weren't won; an openings report as White and Black. "What to work on" picks the biggest weaknesses from these, each linking to a trainer.

## Development

Requires Node 22+, pnpm 10 and Docker (for the local database).

```bash
pnpm install
docker compose up -d                      # Postgres on localhost:54329
pnpm --filter @chess/api migrate          # create the tables
pnpm --filter @chess/api cli invite --admin   # first admin invite code
pnpm --filter @chess/api dev              # API on :3000
pnpm dev                                  # web on :5173, proxies /api to :3000
```

Then open `http://localhost:5173/register?code=<code>`.

```bash
pnpm test        # all tests (API tests use a separate chess_test database)
pnpm typecheck
pnpm build
pnpm --filter @chess/api db:generate      # after changing apps/api/src/db/schema.ts
```

Puzzles: `import-puzzles` downloads the Lichess puzzle database (~250 MB, `.csv.zst`) and keeps the opening-phase puzzles with opening tags that are popular and well rated (see `--help` for the filters). A local `.csv` or `.csv.zst` file works too. Running it again only adds or updates puzzles.

```bash
pnpm --filter @chess/api cli import-puzzles               # or: … import-puzzles ./lichess_db_puzzle.csv.zst
```

Server engines in development: start the engine service with a Stockfish binary, then the API pointed at it.

```bash
STOCKFISH_PATH=/path/to/stockfish pnpm --filter @chess/engine dev   # engine on :3100
ENGINE_HOST=127.0.0.1 pnpm --filter @chess/api dev
```

`pnpm dev` and `pnpm build` copy the Stockfish WASM files (~200 MB) from `node_modules/stockfish` into `apps/web/public/engine/`. These files are git-ignored.

### Cross-origin isolation

Multi-threaded Stockfish needs `SharedArrayBuffer`. The browser only allows it when the page is served with these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The Vite dev and preview servers and the production nginx send them. Without them, the app falls back to the single-threaded engine.

## Layout

```
apps/web/         React + Vite frontend (Dockerfile: nginx with the built app + Stockfish)
apps/api/         Fastify API, Drizzle ORM + Postgres (Dockerfile: API + migrate + admin CLI)
apps/engine/      Engine service for reviews (Dockerfile: Node + official Stockfish 19 Linux binary)
packages/shared/  API types, UCI parsing, win% / accuracy / move classification, opening book,
                  opening lines and traps for the trainer, spaced repetition
```

## Deployment

GitHub Actions builds `ghcr.io/vladi228/chess-web`, `ghcr.io/vladi228/chess-api` and `ghcr.io/vladi228/chess-engine` on every push to `main`. Kubernetes manifests live in a separate (private) cluster repository.

## License

Copyright (C) 2026 vladi228

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. See [LICENSE](LICENSE).

It bundles [Stockfish](https://github.com/official-stockfish/Stockfish) (via
[stockfish.js](https://github.com/nmrugg/stockfish.js) in the web app; the engine image contains the
official Linux release) and Lichess'
[chessground](https://github.com/lichess-org/chessground), both GPL-3.0.
