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
  /** Depth every position of a game review is searched to. */
  reviewDepth: number;
  /** Game reviews also use the server's engines, when it has some. */
  serverEngines: boolean;
  /** Last search in "Load a game" on the analysis board. */
  onlineSource: 'chesscom' | 'lichess';
  onlineUsername: string;
  /** Opening explorer on the analysis board. */
  explorerDb: 'masters' | 'lichess';
  explorerSpeeds: string[];
  explorerRatings: number[];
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
      serverEngines: true,
      onlineSource: 'chesscom',
      onlineUsername: '',
      explorerDb: 'masters',
      explorerSpeeds: ['blitz', 'rapid', 'classical'],
      explorerRatings: [1600, 1800, 2000, 2200, 2500],
      update: (patch) => set(patch),
    }),
    {
      name: 'chess-trainer:settings',
      version: 2,
      // New fields get their defaults: zustand merges the stored settings into the initial state.
      migrate: (state) => state as SettingsStore,
    },
  ),
);
