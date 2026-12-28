import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EngineFlavor } from '../engine/engine';

const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
export const MAX_THREADS = Math.max(1, cores);

export interface Settings {
  flavor: EngineFlavor;
  threads: number;
  hashMb: number;
  multiPv: number;
  depth: number;
  analysisOn: boolean;
  showArrows: boolean;
  /** Depth for reviewing whole games (each position). */
  reviewDepth: number;
  /** Last search in "Load a game" on the analysis board. */
  onlineSource: 'chesscom' | 'lichess';
  onlineUsername: string;
}

interface SettingsStore extends Settings {
  update: (patch: Partial<Settings>) => void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      flavor: 'full',
      threads: Math.max(1, cores - 1),
      hashMb: 128,
      multiPv: 3,
      depth: 30,
      analysisOn: true,
      showArrows: true,
      reviewDepth: 18,
      onlineSource: 'chesscom',
      onlineUsername: '',
      update: (patch) => set(patch),
    }),
    {
      name: 'chess-trainer:settings',
      version: 2,
      // v1 → v2: added reviewDepth (zustand merges the rest of the stored settings).
      migrate: (state) => ({ reviewDepth: 18, ...(state as object) }) as SettingsStore,
    },
  ),
);
