import { Chess } from 'chess.js';
import { create } from 'zustand';
import { parseUci, START_FEN } from '../../lib/chess';

export interface Ply {
  san: string;
  uci: string;
  /** Position after this move. */
  fen: string;
}

/** Where a loaded game came from (shown above the move list). */
export interface GameMeta {
  white: { name: string; rating: number | null };
  black: { name: string; rating: number | null };
  result: string;
  url: string | null;
  /** The original PGN (keeps clock times for the review). */
  pgn?: string;
  /** Number of plies of the original game. */
  plies?: number;
}

interface GameStore {
  startFen: string;
  meta: GameMeta | null;
  plies: Ply[];
  /** Number of plies played on the board (0 = start position). */
  cursor: number;
  orientation: 'white' | 'black';

  play: (uci: string) => boolean;
  goTo: (cursor: number) => void;
  back: () => void;
  forward: () => void;
  first: () => void;
  last: () => void;
  flip: () => void;
  reset: () => void;
  loadFen: (fen: string) => boolean;
  loadPgn: (pgn: string, options?: { meta?: GameMeta; atStart?: boolean }) => boolean;
}

export const currentFen = (s: Pick<GameStore, 'startFen' | 'plies' | 'cursor'>) =>
  s.cursor === 0 ? s.startFen : s.plies[s.cursor - 1]!.fen;

export const useGame = create<GameStore>()((set, get) => ({
  startFen: START_FEN,
  meta: null,
  plies: [],
  cursor: 0,
  orientation: 'white',

  play: (uci) => {
    const state = get();
    const chess = new Chess(currentFen(state));
    let move;
    try {
      move = chess.move(parseUci(uci));
    } catch {
      return false;
    }
    const ply: Ply = { san: move.san, uci: move.lan, fen: move.after };
    // Same move as the next one in the list: just step forward, keep the rest.
    if (state.plies[state.cursor]?.uci === ply.uci) {
      set({ cursor: state.cursor + 1 });
    } else {
      set({ plies: [...state.plies.slice(0, state.cursor), ply], cursor: state.cursor + 1 });
    }
    return true;
  },

  goTo: (cursor) => set((s) => ({ cursor: Math.max(0, Math.min(s.plies.length, cursor)) })),
  back: () => get().goTo(get().cursor - 1),
  forward: () => get().goTo(get().cursor + 1),
  first: () => set({ cursor: 0 }),
  last: () => set((s) => ({ cursor: s.plies.length })),
  flip: () => set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' })),
  reset: () => set({ startFen: START_FEN, plies: [], cursor: 0, meta: null }),

  loadFen: (fen) => {
    try {
      const chess = new Chess(fen.trim());
      set({ startFen: chess.fen(), plies: [], cursor: 0, meta: null });
      return true;
    } catch {
      return false;
    }
  },

  loadPgn: (pgn, options = {}) => {
    const chess = new Chess();
    try {
      chess.loadPgn(pgn.trim());
    } catch {
      return false;
    }
    const history = chess.history({ verbose: true });
    const startFen = history[0]?.before ?? chess.getHeaders()['FEN'] ?? START_FEN;
    const plies = history.map((m) => ({ san: m.san, uci: m.lan, fen: m.after }));
    const meta = options.meta ? { ...options.meta, pgn: pgn.trim(), plies: plies.length } : null;
    set({ startFen, plies, cursor: options.atStart ? 0 : plies.length, meta });
    return true;
  },
}));
