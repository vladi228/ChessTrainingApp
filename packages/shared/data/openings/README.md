# Opening names

`a.tsv` … `e.tsv` are from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings)
(CC0 public domain). `pnpm --filter @chess/shared openings` turns them into `src/openings-data.json`:
every position on any named line (so we know when a game is still "in book"), and the ECO code + name
for positions that end a named line.

To update: download the five files again from the repository above and rerun the script.
