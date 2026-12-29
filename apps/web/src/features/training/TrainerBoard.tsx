import type { Classification, Side } from '@chess/shared';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, type Square } from 'chess.js';
import { type ReactNode, useMemo, useState } from 'react';
import { legalDests } from '../../lib/chess';
import { Board } from '../board/Board';
import { PromotionPicker } from '../board/PromotionPicker';
import { MoveBadge } from '../games/MoveBadge';

const NO_DESTS = new Map<Key, Key[]>();

export const uciShape = (uci: string, brush: 'green' | 'red' | 'blue' | 'paleGrey' = 'green'): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
});

/** A board for the trainers: the user moves only when `interactive`, promotions included. */
export function TrainerBoard({
  fen,
  orientation,
  lastMove,
  interactive,
  shapes,
  revision,
  badge,
  onMove,
}: {
  fen: string;
  orientation: Side;
  /** UCI of the move that led here. */
  lastMove?: string | null;
  interactive: boolean;
  shapes?: DrawShape[];
  revision?: number;
  badge?: { square: string; classification: Classification } | null;
  onMove: (uci: string) => void;
}) {
  const [promotion, setPromotion] = useState<{ from: Key; to: Key } | null>(null);
  // Bumped when a promotion is cancelled, to put the pawn back.
  const [cancelled, setCancelled] = useState(0);
  const position = useMemo(() => {
    const chess = new Chess(fen);
    return { chess, turn: chess.turn() === 'w' ? ('white' as const) : ('black' as const), check: chess.isCheck(), dests: legalDests(chess) };
  }, [fen]);

  const onBoardMove = (from: Key, to: Key) => {
    const piece = position.chess.get(from as Square);
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) setPromotion({ from, to });
    else onMove(from + to);
  };

  return (
    <div className="board-size relative">
      <Board
        fen={fen}
        orientation={orientation}
        turnColor={position.turn}
        dests={interactive ? position.dests : NO_DESTS}
        lastMove={lastMove ? ([lastMove.slice(0, 2), lastMove.slice(2, 4)] as [Key, Key]) : undefined}
        check={position.check}
        shapes={shapes}
        revision={`${revision ?? 0}:${cancelled}`}
        onMove={onBoardMove}
      />
      {badge && <MoveBadge square={badge.square} classification={badge.classification} orientation={orientation} />}
      {promotion && (
        <PromotionPicker
          color={position.turn}
          onCancel={() => {
            setPromotion(null);
            setCancelled((n) => n + 1);
          }}
          onPick={(role) => {
            onMove(promotion.from + promotion.to + role);
            setPromotion(null);
          }}
        />
      )}
    </div>
  );
}

/** Board on the left, panel on the right (stacked on small screens). */
export function TrainerLayout({ board, children }: { board: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-fit items-start gap-4 lg:grid-cols-[auto_24rem]">
      <div className="flex flex-col gap-2">{board}</div>
      <aside className="flex min-w-0 flex-col gap-3">{children}</aside>
    </div>
  );
}
