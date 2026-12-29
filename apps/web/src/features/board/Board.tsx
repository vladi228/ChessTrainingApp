import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Color, Dests, Key } from '@lichess-org/chessground/types';
import { useEffect, useRef } from 'react';

export interface BoardProps {
  fen: string;
  orientation: Color;
  turnColor: Color;
  dests: Dests;
  lastMove?: [Key, Key];
  check: boolean;
  shapes?: DrawShape[];
  viewOnly?: boolean;
  /** Change it to put the pieces back to `fen` even though `fen` is the same (e.g. a refused move). */
  revision?: number | string;
  onMove: (orig: Key, dest: Key) => void;
}

/** React wrapper around Lichess' chessground board. */
export function Board({ fen, orientation, turnColor, dests, lastMove, check, shapes = [], viewOnly, revision, onMove }: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, showDests: true, events: { after: (o, d) => onMoveRef.current(o, d) } },
      premovable: { enabled: false },
      drawable: { enabled: true, defaultSnapToValidMove: true },
    });
    // Chessground caches the board size; redraw when the container is resized.
    const observer = new ResizeObserver(() => api.current?.redrawAll());
    observer.observe(el.current);
    return () => {
      observer.disconnect();
      api.current?.destroy();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.set({
      fen,
      orientation,
      turnColor,
      lastMove,
      check: check ? turnColor : false,
      viewOnly,
      movable: { color: viewOnly ? undefined : turnColor, dests },
    });
  }, [fen, orientation, turnColor, dests, lastMove, check, viewOnly, revision]);

  useEffect(() => {
    api.current?.setAutoShapes(shapes);
  }, [shapes]);

  return <div ref={el} className="h-full w-full" />;
}
