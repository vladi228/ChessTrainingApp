import type { Score } from '@chess/shared';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, type Square } from 'chess.js';
import type { EngineLine } from '../../engine/engineStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { analyzePosition, stopAnalysis, useEngineState } from '../../engine/engineStore';
import { legalDests, parseUci } from '../../lib/chess';
import { useSettings } from '../../lib/settings';
import { Board } from '../board/Board';
import { PromotionPicker } from '../board/PromotionPicker';
import { EngineLines } from './EngineLines';
import { EngineSettings } from './EngineSettings';
import { EvalBar } from './EvalBar';
import { currentFen, useGame } from './gameStore';
import { GameMetaBar } from './GameMetaBar';
import { LoadGame } from './LoadGame';
import { ClassIcon } from '../../components/ClassIcon';
import { Explorer } from './Explorer';
import { MoveList } from './MoveList';
import { NavButtons } from '../board/NavButtons';
import { OpeningName } from '../../components/OpeningName';
import { useOpeningBook } from '../../lib/openings';
import { boardPgn, saveReviewSubject, subjectFromBoard } from '../../lib/boardReview';
import { useMyGameLookup } from '../../lib/myGames';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../../lib/auth';

const NO_LINES: EngineLine[] = [];

export function AnalysisPage() {
  const { t } = useTranslation();
  const game = useGame();
  const navigate = useNavigate();
  // A game of mine that's imported (and unchanged on the board): its saved review, not a new one.
  const metaUrl = game.meta?.url ?? null;
  const mine = useMyGameLookup(metaUrl ? [metaUrl] : [])[metaUrl ?? ''] ?? null;
  const unchanged = useMemo(
    () => !!game.meta?.pgn && boardPgn({ startFen: game.startFen, plies: game.plies, meta: game.meta, orientation: 'white' }) === game.meta.pgn,
    [game.meta, game.plies, game.startFen],
  );
  const savedGame = mine && unchanged ? mine : null;
  const reviewBoardGame = () => {
    if (savedGame) {
      navigate(`/games/${savedGame.id}`);
      return;
    }
    const resultText = (r: string) =>
      t(r === '1-0' ? 'review.result.white' : r === '0-1' ? 'review.result.black' : r === '1/2-1/2' ? 'review.result.draw' : 'review.result.none');
    saveReviewSubject(subjectFromBoard({ startFen: game.startFen, plies: game.plies, meta: game.meta, orientation: game.orientation }, resultText));
    navigate('/review');
  };
  const settings = useSettings();
  const engine = useEngineState();
  const fen = currentFen(game);
  const [promotion, setPromotion] = useState<{ from: Key; to: Key } | null>(null);

  const position = useMemo(() => {
    const chess = new Chess(fen);
    const turn = chess.turn() === 'w' ? 'white' : 'black';
    let gameOver: string | null = null;
    if (chess.isCheckmate())
      gameOver = t('engine.gameOver.checkmate', { winner: t(turn === 'white' ? 'engine.black' : 'engine.white') });
    else if (chess.isStalemate()) gameOver = t('engine.gameOver.stalemate');
    else if (chess.isDraw()) gameOver = t('engine.gameOver.draw');
    return { chess, turn, dests: legalDests(chess), check: chess.isCheck(), gameOver, mated: chess.isCheckmate() } as const;
  }, [fen, t]);

  // Analyse whenever the position or engine settings change.
  const { analysisOn, flavor, threads, hashMb, multiPv, depth } = settings;
  useEffect(() => {
    if (!analysisOn || position.gameOver) {
      stopAnalysis();
      return;
    }
    void analyzePosition(fen, useSettings.getState());
  }, [fen, position.gameOver, analysisOn, flavor, threads, hashMb, multiPv, depth]);

  // Leaving the page: don't keep the engine busy in the background.
  useEffect(() => () => stopAnalysis(), []);

  // Keep showing the previous score until the new position has one (avoids the bar jumping to 0).
  const lastScore = useRef<Score | null>(null);
  const linesForFen = engine.fen === fen ? engine.lines : NO_LINES;
  let score: Score | null = analysisOn ? (linesForFen[0]?.score ?? lastScore.current) : null;
  lastScore.current = score;
  const winner = position.mated ? (position.turn === 'white' ? 'black' : 'white') : undefined;
  if (winner) score = null;

  const shapes = useMemo<DrawShape[]>(() => {
    if (!settings.showArrows || !analysisOn) return [];
    return linesForFen
      .filter((l) => l.pv[0])
      .map((l, i) => {
        const { from, to } = parseUci(l.pv[0]!);
        return i === 0
          ? { orig: from, dest: to, brush: 'paleBlue' }
          : { orig: from, dest: to, brush: 'paleGrey', modifiers: { lineWidth: 7 } };
      });
  }, [linesForFen, settings.showArrows, analysisOn]);

  const play = useCallback((uci: string) => game.play(uci), [game]);

  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = position.chess.get(from as Square);
      const lastRank = to[1] === '8' || to[1] === '1';
      if (piece?.type === 'p' && lastRank) setPromotion({ from, to });
      else play(from + to);
    },
    [position.chess, play],
  );

  // Opening name and book moves for the moves on the board.
  const book = useOpeningBook();
  const loggedIn = useAuth((s) => !!s.user);
  const openings = useMemo(
    () => (book ? book.classify([game.startFen, ...game.plies.map((p) => p.fen)]) : null),
    [book, game.startFen, game.plies],
  );

  const ply = game.cursor > 0 ? game.plies[game.cursor - 1] : undefined;
  const lastMove = ply ? ([ply.uci.slice(0, 2), ply.uci.slice(2, 4)] as [Key, Key]) : undefined;

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const g = useGame.getState();
      const actions: Record<string, () => void> = {
        ArrowLeft: g.back,
        ArrowRight: g.forward,
        ArrowUp: g.first,
        ArrowDown: g.last,
        f: g.flip,
      };
      const action = actions[e.key];
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="mx-auto grid w-fit items-start gap-4 p-4 lg:grid-cols-[auto_24rem]">
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <EvalBar score={score} winner={winner} orientation={game.orientation} />
          <div className="board-size relative">
            <Board
              fen={fen}
              orientation={game.orientation}
              turnColor={position.turn}
              dests={position.dests}
              lastMove={lastMove}
              check={position.check}
              shapes={shapes}
              onMove={onMove}
            />
            {promotion && (
              <PromotionPicker
                color={position.turn}
                onCancel={() => setPromotion(null)}
                onPick={(role) => {
                  play(promotion.from + promotion.to + role);
                  setPromotion(null);
                }}
              />
            )}
          </div>
        </div>
        <NavButtons
          atStart={game.cursor === 0}
          atEnd={game.cursor === game.plies.length}
          onFirst={game.first}
          onBack={game.back}
          onForward={game.forward}
          onLast={game.last}
          onFlip={game.flip}
          onReset={game.reset}
        />
      </div>

      <aside className="flex min-w-0 flex-col gap-3">
        <EngineLines fen={fen} gameOverText={position.gameOver} onPlay={play} />
        <section className="rounded-lg bg-neutral-800">
          <div className="flex items-center gap-2 border-b border-neutral-700 px-3 py-1">
            <OpeningName
              opening={openings?.openingAt[game.cursor] ?? null}
              inBook={openings?.book[game.cursor]}
              atStart={game.cursor === 0}
              bare
            />
            {loggedIn && openings?.openingAt[game.cursor] && (
              <Link
                to={`/training/openings?deck=${encodeURIComponent(openings.openingAt[game.cursor]!.name)}`}
                title={t('training.trainThis')}
                className="shrink-0 rounded-md bg-neutral-700 px-2.5 py-1 text-xs font-semibold hover:bg-neutral-600"
              >
                🎯 {t('training.trainShort')}
              </Link>
            )}
            {game.plies.length >= 2 && (
              <button
                type="button"
                onClick={reviewBoardGame}
                title={savedGame?.reviewed ? t('review.openSavedTitle') : t('review.reviewThisGame')}
                className="shrink-0 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold hover:bg-emerald-600"
              >
                ★ {savedGame?.reviewed ? t('review.openSaved') : t('review.reviewShort')}
              </button>
            )}
          </div>
          <GameMetaBar bare />
          <MoveList
            inline
            sans={game.plies.map((p) => p.san)}
            cursor={game.cursor}
            startFen={game.startFen}
            onSelect={game.goTo}
            className="max-h-36"
            annotate={(i) => (openings?.book[i + 1] ? <ClassIcon c="book" className="h-3.5 w-3.5" /> : null)}
          />
        </section>
        <Explorer fen={fen} onPlay={play} />
        <LoadGame fen={fen} />
        <EngineSettings />
      </aside>
    </div>
  );
}
