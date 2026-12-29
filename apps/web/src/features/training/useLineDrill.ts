import type { Side } from '@chess/shared';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseUci, START_FEN } from '../../lib/chess';

export type DrillFeedback =
  | { kind: 'good'; san: string }
  /** A wrong move: the right one is shown, and has to be played to go on. */
  | { kind: 'wrong'; san: string; expected: string; expectedSan: string }
  /** Another book move: not wrong, but this line goes on differently. */
  | { kind: 'other'; san: string }
  | { kind: 'hint'; expected: string; expectedSan: string };

/** Positions and SAN of a line (stops at an illegal move, which the data shouldn't have). */
export function replayLine(moves: readonly string[], startFen = START_FEN) {
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  const sans: string[] = [];
  for (const uci of moves) {
    try {
      sans.push(chess.move(parseUci(uci)).san);
    } catch {
      break;
    }
    fens.push(chess.fen());
  }
  return { fens, sans, moves: moves.slice(0, sans.length) };
}

const sideAt = (fen: string): Side => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

/**
 * Plays a known line with the user: the user has to find `color`'s moves, the other side's moves
 * are played after a short pause. Remount (React key) to start another line.
 */
export function useLineDrill({
  moves,
  color,
  accept,
  delayMs = 500,
  onDone,
}: {
  moves: readonly string[];
  color: Side;
  /** Another move that is fine here (not this line's, but not a mistake either). */
  accept?: (played: readonly string[], uci: string) => boolean;
  delayMs?: number;
  /** Called once at the end: `clean` when there was no wrong move and no hint. */
  onDone?: (clean: boolean) => void;
}) {
  const line = useMemo(() => replayLine(moves), [moves]);
  const [ply, setPly] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [hinted, setHinted] = useState(false);
  const [feedback, setFeedback] = useState<DrillFeedback | null>(null);
  const [revision, setRevision] = useState(0);
  const total = line.moves.length;
  const done = ply >= total;
  const userTurn = !done && sideAt(line.fens[ply]!) === color;

  // The other side's moves.
  useEffect(() => {
    if (done || userTurn) return;
    const timer = setTimeout(() => {
      setPly((p) => p + 1);
      // "Correct" was for the last move; now the prompt is "your move" again.
      setFeedback((f) => (f?.kind === 'good' ? null : f));
    }, ply === 0 ? 300 : delayMs);
    return () => clearTimeout(timer);
  }, [done, userTurn, ply, delayMs]);

  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const reported = useRef(false);
  useEffect(() => {
    if (done && !reported.current) {
      reported.current = true;
      onDoneRef.current?.(mistakes === 0 && !hinted);
    }
  }, [done, mistakes, hinted]);

  const sanOf = (fen: string, uci: string) => {
    try {
      return new Chess(fen).move(parseUci(uci)).san;
    } catch {
      return uci;
    }
  };

  const play = useCallback(
    (uci: string) => {
      if (!userTurn) return;
      const fen = line.fens[ply]!;
      const expected = line.moves[ply]!;
      if (uci === expected) {
        setFeedback({ kind: 'good', san: line.sans[ply]! });
        setPly(ply + 1);
        return;
      }
      setRevision((r) => r + 1); // the piece goes back
      const san = sanOf(fen, uci);
      if (accept?.(line.moves.slice(0, ply), uci)) {
        setFeedback({ kind: 'other', san });
        return;
      }
      setMistakes((m) => m + 1);
      setFeedback({ kind: 'wrong', san, expected, expectedSan: line.sans[ply]! });
    },
    [userTurn, line, ply, accept],
  );

  const hint = useCallback(() => {
    if (!userTurn) return;
    setHinted(true);
    setFeedback({ kind: 'hint', expected: line.moves[ply]!, expectedSan: line.sans[ply]! });
  }, [userTurn, line, ply]);

  return {
    fen: line.fens[ply]!,
    lastMove: ply > 0 ? line.moves[ply - 1]! : null,
    ply,
    total,
    sans: line.sans.slice(0, ply),
    userTurn,
    done,
    clean: mistakes === 0 && !hinted,
    mistakes,
    feedback,
    revision,
    play,
    hint,
  };
}
