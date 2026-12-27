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
      update: (patch) => set(patch),
    }),
    { name: 'chess-trainer:settings', version: 1 },
  ),
);
