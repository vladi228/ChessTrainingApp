#!/usr/bin/env node
// A tiny stand-in for Stockfish that speaks enough UCI for the tests: every search reports two
// lines at the requested depth and the first legal-looking move. "go depth 30" never finishes
// on its own (until "stop"), to test cancelling.
import { createInterface } from 'node:readline';

const out = (s) => process.stdout.write(`${s}\n`);
let pending = null;
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line === 'uci') {
    out('id name FakeFish 1');
    out('uciok');
  } else if (line === 'isready') out('readyok');
  else if (line.startsWith('go depth')) {
    const depth = Number(line.split(' ')[2]);
    const finish = () => {
      out(`info depth ${Math.min(depth, 12)} multipv 1 score cp 35 pv e2e4 e7e5`);
      out(`info depth ${Math.min(depth, 12)} multipv 2 score cp 10 pv d2d4 d7d5`);
      out('bestmove e2e4');
      pending = null;
    };
    if (depth === 30) pending = finish;
    else finish();
  } else if (line === 'stop') pending?.();
  else if (line === 'quit') process.exit(0);
});
