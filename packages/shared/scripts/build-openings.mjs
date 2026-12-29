// Builds two files from the Lichess opening TSVs in data/openings:
// - src/openings-data.json: { names: [[eco, name], ...], positions: { epd: nameIndex | -1 } }
//   -1 = the position is on a named line (book) but has no name of its own.
// - src/opening-lines.json: [[eco, name, "uci uci ..."], ...], every named line, for the trainer.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const dir = new URL('../data/openings/', import.meta.url);
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

const names = [];
const positions = new Map();
const trainerLines = [];
let lines = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsv')).sort()) {
  const rows = readFileSync(new URL(file, dir), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    const replay = new Chess();
    const ucis = [];
    for (const move of chess.history()) {
      ucis.push(replay.move(move).lan);
      const key = epd(replay.fen());
      if (!positions.has(key)) positions.set(key, -1);
    }
    const key = epd(replay.fen());
    // First name wins when two lines reach the same position.
    if (positions.get(key) === -1) {
      positions.set(key, names.length);
      names.push([eco, name]);
    }
    trainerLines.push([eco, name, ucis.join(' ')]);
    lines++;
  }
}

const out = new URL('../src/openings-data.json', import.meta.url);
writeFileSync(out, JSON.stringify({ names, positions: Object.fromEntries(positions) }));
writeFileSync(new URL('../src/opening-lines.json', import.meta.url), JSON.stringify(trainerLines));
console.log(`${lines} lines → ${names.length} named positions, ${positions.size} book positions`);
