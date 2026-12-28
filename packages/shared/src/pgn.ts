/** Remaining time in ms after each ply, from `{[%clk 0:02:57.6]}` comments; null if missing or incomplete. */
export function parseClocks(pgn: string, plies: number): number[] | null {
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map(
    ([, h, m, s]) => Math.round(((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000),
  );
  return clocks.length === plies && plies > 0 ? clocks : null;
}
