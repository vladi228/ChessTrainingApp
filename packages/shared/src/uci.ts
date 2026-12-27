import type { Score } from './score';

export interface UciInfo {
  depth: number;
  seldepth?: number;
  multipv: number;
  /** Relative to the side to move, exactly as the engine reports it. */
  score?: Score;
  /** Set when the score is only a bound (search not finished at this depth). */
  bound?: 'lower' | 'upper';
  nodes?: number;
  nps?: number;
  timeMs?: number;
  hashfull?: number;
  /** Principal variation in UCI notation (e.g. "e2e4"). */
  pv: string[];
}

const INT_FIELDS = {
  depth: 'depth',
  seldepth: 'seldepth',
  multipv: 'multipv',
  nodes: 'nodes',
  nps: 'nps',
  time: 'timeMs',
  hashfull: 'hashfull',
} as const;

/** Parse a UCI `info ...` line. Returns null for lines without a depth (e.g. `info string ...`). */
export function parseInfoLine(line: string): UciInfo | null {
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'info') return null;

  const info: Partial<UciInfo> & { pv: string[] } = { multipv: 1, pv: [] };

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === 'string') return null;

    if (token in INT_FIELDS) {
      const key = INT_FIELDS[token as keyof typeof INT_FIELDS];
      info[key] = Number(tokens[++i]);
    } else if (token === 'score') {
      const type = tokens[++i];
      const value = Number(tokens[++i]);
      if ((type === 'cp' || type === 'mate') && Number.isFinite(value)) info.score = { type, value };
      const next = tokens[i + 1];
      if (next === 'lowerbound' || next === 'upperbound') {
        info.bound = next === 'lowerbound' ? 'lower' : 'upper';
        i++;
      }
    } else if (token === 'pv') {
      info.pv = tokens.slice(i + 1);
      break;
    }
  }

  if (info.depth === undefined || !Number.isFinite(info.depth)) return null;
  return info as UciInfo;
}

/** Parse `bestmove e2e4 ponder e7e5`. Returns null for other lines; move is null for `bestmove (none)`. */
export function parseBestMove(line: string): { move: string | null } | null {
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'bestmove') return null;
  const move = tokens[1];
  return { move: move && move !== '(none)' ? move : null };
}
