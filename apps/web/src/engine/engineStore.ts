import { type Score, toWhitePov } from '@chess/shared';
import { create } from 'zustand';
import type { Settings } from '../lib/settings';
import { canUseFlavor, Engine, type EngineFlavor } from './engine';

export interface EngineLine {
  multipv: number;
  depth: number;
  /** White's point of view. */
  score: Score;
  pv: string[];
}

interface EngineState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;
  error: string | null;
  name: string;
  flavor: EngineFlavor | null;
  /** True when the requested flavor needed cross-origin isolation and we fell back. */
  fellBack: boolean;
  /** Position the lines belong to. */
  fen: string | null;
  lines: EngineLine[];
  depth: number;
  nps: number;
  thinking: boolean;
}

export const useEngineState = create<EngineState>()(() => ({
  status: 'idle',
  progress: 0,
  error: null,
  name: 'Stockfish',
  flavor: null,
  fellBack: false,
  fen: null,
  lines: [],
  depth: 0,
  nps: 0,
  thinking: false,
}));

class SupersededError extends Error {}

let engine: Engine | null = null;
let loading: Promise<Engine> | null = null;
let loadingFlavor: EngineFlavor | null = null;

function resolveFlavor(wanted: EngineFlavor): { flavor: EngineFlavor; fellBack: boolean } {
  if (canUseFlavor(wanted)) return { flavor: wanted, fellBack: false };
  return { flavor: 'full-single', fellBack: true };
}

async function getEngine(wanted: EngineFlavor): Promise<Engine> {
  const { flavor, fellBack } = resolveFlavor(wanted);
  if (engine?.flavor === flavor) return engine;
  if (loading && loadingFlavor === flavor) return loading;

  engine?.terminate();
  engine = null;
  loadingFlavor = flavor;
  useEngineState.setState({ status: 'loading', progress: 0, error: null, flavor, fellBack, lines: [], thinking: false });

  const e = new Engine(flavor);
  const superseded = () => loadingFlavor !== flavor; // user switched flavor while this one loaded
  const promise: Promise<Engine> = e
    .init((progress) => {
      if (!superseded()) useEngineState.setState({ progress });
    })
    .then(() => {
      if (superseded()) throw new SupersededError();
      engine = e;
      loading = null;
      loadingFlavor = null;
      useEngineState.setState({ status: 'ready', name: e.name });
      return e;
    })
    .catch((err: unknown) => {
      e.terminate();
      if (err instanceof SupersededError || superseded()) throw new SupersededError();
      loading = null;
      loadingFlavor = null;
      useEngineState.setState({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      throw err;
    });
  loading = promise;
  return promise;
}

// Info lines arrive many times per second; batch them into one store update per frame.
let pending: { fen: string; lines: Map<number, EngineLine>; depth: number; nps: number } | null = null;
let frame = 0;
function flush() {
  frame = 0;
  if (!pending) return;
  const { fen, lines, depth, nps } = pending;
  useEngineState.setState({ fen, lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv), depth, nps });
}

let requestId = 0;

export async function analyzePosition(fen: string, settings: Settings): Promise<void> {
  const id = ++requestId;
  let e: Engine;
  try {
    e = await getEngine(settings.flavor);
  } catch {
    return;
  }
  if (id !== requestId) return; // superseded while the engine was loading

  e.setOptions({ threads: settings.threads, hashMb: settings.hashMb, multiPv: settings.multiPv });
  const lines = new Map<number, EngineLine>();
  pending = { fen, lines, depth: 0, nps: 0 };
  useEngineState.setState({ fen, lines: [], depth: 0, nps: 0, thinking: true });

  e.analyze({
    fen,
    depth: settings.depth,
    onInfo: (info, sideToMove) => {
      if (!info.score || info.multipv > settings.multiPv) return;
      if (info.bound && lines.has(info.multipv)) return; // keep the last exact score
      lines.set(info.multipv, {
        multipv: info.multipv,
        depth: info.depth,
        score: toWhitePov(info.score, sideToMove),
        pv: info.pv,
      });
      if (pending?.fen === fen) {
        pending.depth = Math.max(pending.depth, info.depth);
        if (info.nps) pending.nps = info.nps;
      }
      if (!frame) frame = requestAnimationFrame(flush);
    },
    onDone: () => {
      if (id === requestId) useEngineState.setState({ thinking: false });
    },
  });
}

export function stopAnalysis(): void {
  requestId++;
  engine?.stop();
  useEngineState.setState({ thinking: false });
}

/** Load the engine without analysing anything yet (e.g. when the user changes flavor). */
export function preloadEngine(flavor: EngineFlavor): void {
  getEngine(flavor).catch(() => {});
}
