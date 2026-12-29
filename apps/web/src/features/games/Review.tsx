import {
  type AnalysisMove,
  type Classification,
  CLASSIFICATIONS,
  formatScore,
  type GameAnalysis,
  type GamePlayer,
  PIECE_VALUES,
  type PositionEval,
  PV_LENGTH,
  type Score,
  type Side,
} from '@chess/shared';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { ClassIcon } from '../../components/ClassIcon';
import { OpeningName } from '../../components/OpeningName';
import { Alert, Button } from '../../components/ui';
import { analyzeGame, DEFAULT_REVIEW_DEPTH, REVIEW_DEPTHS, searchLine, useEngineState } from '../../engine/engineStore';
import { errorCode } from '../../lib/api';
import { moveNumberLabel, parseUci, pvToSan } from '../../lib/chess';
import { CLASS_STYLE } from '../../lib/classification';
import { formatAccuracy } from '../../lib/format';
import { useOpeningBook } from '../../lib/openings';
import { useSettings } from '../../lib/settings';
import { EvalBar } from '../analysis/EvalBar';
import { useGame } from '../analysis/gameStore';
import { MoveList } from '../analysis/MoveList';
import { Board } from '../board/Board';
import { NavButtons } from '../board/NavButtons';
import { MoveBadge } from './MoveBadge';
import { EvalGraph } from './EvalGraph';

const NO_DESTS = new Map<Key, Key[]>();

/** What the review page shows about a game, wherever it comes from. */
export interface ReviewSubject {
  pgn: string;
  white: GamePlayer;
  black: GamePlayer;
  /** Side at the bottom of the board when the page opens. */
  orientation: Side;
  /** Marked "you" next to the player name. */
  you: Side | null;
  /** E.g. "Win" or "White won". */
  headline: string;
  /** E.g. "Blitz 3+0 · Jul 25, 2023". */
  details: string | null;
  /** E.g. "by resignation". */
  reason: string | null;
  url: string | null;
  urlLabel: string | null;
  /** Remaining time (ms) after each ply. */
  clocks: number[] | null;
  /** Accuracy reported by Chess.com, for comparison. */
  externalAccuracy: { white: number; black: number } | null;
  /** PGN result ("1-0", "0-1", "1/2-1/2", "*") for the analysis board. */
  result: string;
}

interface Props {
  subject: ReviewSubject;
  analysis: GameAnalysis | null;
  /** Turns the engine's evaluations into a review (saved on the server, or computed locally). */
  onAnalyzed: (evals: PositionEval[], depth: number, engine: string) => Promise<GameAnalysis>;
  back: { to: string; label: string } | null;
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 100)) / 10;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = total < 20 ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Moves of a line shown on the board (best line, or what a mistake allows). */
const SHOWN_LINE = 8;
/** Moves that get a "Show best move" button, and those that also get "Why is it bad?". */
const SHOW_BEST: ReadonlySet<Classification> = new Set(['excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder']);
const SHOW_WHY: ReadonlySet<Classification> = new Set(['inaccuracy', 'mistake', 'blunder']);

type LineKind = 'best' | 'why';

interface LinePreview {
  kind: LineKind;
  /** Positions of the line: [0] is where it starts, [k] after k moves. */
  fens: string[];
  sans: string[];
  ucis: string[];
  step: number;
  /** Evaluation the line belongs to (White's point of view). */
  score: Score | null;
  /** E.g. "loses 3 pawns of material" for a mistake's refutation. */
  note: string | null;
  /** Moves of the line shown so far: it opens with one, the player asks for more. */
  revealed: number;
}

/** Material of White minus Black, in pawns. */
function materialBalance(fen: string): number {
  let sum = 0;
  for (const ch of fen.split(' ')[0]!) {
    const v = PIECE_VALUES[ch.toLowerCase()];
    if (v !== undefined) sum += ch === ch.toUpperCase() ? v : -v;
  }
  return sum;
}

function playLine(startFen: string, ucis: string[]): Pick<LinePreview, 'fens' | 'sans' | 'ucis'> {
  const chess = new Chess(startFen);
  const out = { fens: [startFen], sans: [] as string[], ucis: [] as string[] };
  for (const uci of ucis.slice(0, SHOWN_LINE)) {
    try {
      out.sans.push(chess.move(parseUci(uci)).san);
    } catch {
      break;
    }
    out.ucis.push(uci);
    out.fens.push(chess.fen());
  }
  return out;
}

function ClassBadge({ c }: { c: Classification }) {
  return <ClassIcon c={c} className="h-4 w-4" />;
}

function PlayerBar({ player, side, you, clock }: { player: GamePlayer; side: Side; you: boolean; clock: number | null }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 py-1 text-sm">
      <span className={`h-3 w-3 rounded-sm border border-neutral-500 ${side === 'white' ? 'bg-neutral-100' : 'bg-neutral-950'}`} />
      <span className="font-semibold">{player.name}</span>
      <span className="text-neutral-400">({player.rating ?? '?'})</span>
      {you && <span className="text-xs text-emerald-400">{t('review.you')}</span>}
      {clock !== null && <span className="ml-auto rounded bg-neutral-800 px-2 py-0.5 font-mono">{formatClock(clock)}</span>}
    </div>
  );
}

export function Review({ subject, analysis: initialAnalysis, onAnalyzed, back }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const savedDepth = useSettings((s) => s.reviewDepth);
  const reviewDepth = (REVIEW_DEPTHS as readonly number[]).includes(savedDepth) ? savedDepth : DEFAULT_REVIEW_DEPTH;
  const updateSettings = useSettings((s) => s.update);
  const engine = useEngineState();

  const [analysis, setAnalysis] = useState<GameAnalysis | null>(initialAnalysis);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [orientation, setOrientation] = useState<Side>(subject.orientation);
  const [progress, setProgress] = useState<{ done: number; total: number; startedAt: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Engine lines from the last review run, by position (FEN). */
  const [lines, setLines] = useState<Map<string, string[]>>(() => new Map());
  const [preview, setPreview] = useState<LinePreview | null>(null);
  const [lineLoading, setLineLoading] = useState<LineKind | null>(null);
  const lineAbort = useRef<AbortController | null>(null);

  useEffect(() => setAnalysis(initialAnalysis), [initialAnalysis]);

  // Leaving the page cancels a running analysis.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      lineAbort.current?.abort();
    },
    [],
  );

  const replay = useMemo(() => {
    const chess = new Chess();
    chess.loadPgn(subject.pgn);
    const history = chess.history({ verbose: true });
    const startFen = history[0]?.before ?? chess.fen();
    return { startFen, plies: history.map((m) => ({ san: m.san, uci: m.lan, fen: m.after })) };
  }, [subject.pgn]);

  const book = useOpeningBook();
  const fens = useMemo(() => [replay.startFen, ...replay.plies.map((p) => p.fen)], [replay]);
  const openings = useMemo(() => (book ? book.classify(fens) : null), [book, fens]);

  const moves: AnalysisMove[] = analysis?.moves ?? [];
  const scores: Score[] = analysis ? [analysis.startEval, ...moves.map((m) => m.evalAfter)] : [];
  const plyCount = replay.plies.length;
  const fen = fens[cursor] ?? fens[0]!;
  const whiteStarts = replay.startFen.split(' ')[1] !== 'b';

  const closeLine = useCallback(() => {
    lineAbort.current?.abort();
    lineAbort.current = null;
    setLineLoading(null);
    setPreview(null);
  }, []);

  const goTo = useCallback(
    (c: number) => {
      closeLine();
      setCursor(Math.max(0, Math.min(plyCount, c)));
    },
    [plyCount, closeLine],
  );

  /** Steps through the shown line; stepping past the moves shown so far shows the next one. */
  const stepLine = useCallback((to: (step: number, last: number, revealed: number) => number) => {
    setPreview((p) => {
      if (!p) return p;
      const step = Math.max(0, Math.min(p.fens.length - 1, to(p.step, p.fens.length - 1, p.revealed)));
      return { ...p, step, revealed: Math.max(p.revealed, step) };
    });
  }, []);

  const nav = preview
    ? {
        atStart: preview.step === 0,
        atEnd: preview.step === preview.fens.length - 1,
        first: () => stepLine(() => 0),
        back: () => stepLine((s) => s - 1),
        forward: () => stepLine((s) => s + 1),
        last: () => stepLine((_, last) => last),
      }
    : {
        atStart: cursor === 0,
        atEnd: cursor === plyCount,
        first: () => goTo(0),
        back: () => goTo(cursor - 1),
        forward: () => goTo(cursor + 1),
        last: () => goTo(plyCount),
      };
  const navRef = useRef(nav);
  navRef.current = nav;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const n = navRef.current;
      const actions: Record<string, () => void> = {
        ArrowLeft: n.back,
        ArrowRight: n.forward,
        ArrowUp: n.first,
        ArrowDown: n.last,
        Escape: closeLine,
        f: () => setOrientation((o) => (o === 'white' ? 'black' : 'white')),
      };
      const action = actions[e.key];
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeLine]);

  const position = useMemo(() => {
    const chess = new Chess(fen);
    return { turn: chess.turn() === 'w' ? ('white' as const) : ('black' as const), check: chess.isCheck(), mated: chess.isCheckmate() };
  }, [fen]);

  // Best move in the current position (= what the engine wanted instead of the next move).
  const bestHere = analysis ? (cursor === 0 ? analysis.startBest : (moves[cursor]?.bestBefore ?? null)) : null;
  const shapes = useMemo<DrawShape[]>(() => {
    if (!bestHere) return [];
    const { from, to } = parseUci(bestHere);
    return [{ orig: from, dest: to, brush: 'paleBlue' }];
  }, [bestHere]);

  const run = async () => {
    closeLine();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setProgress({ done: 0, total: fens.length, startedAt: 0 });
    let startedAt = 0;
    try {
      const { evals, engine: engineName, depth } = await analyzeGame(
        fens,
        reviewDepth,
        (done, total) => {
          startedAt ||= performance.now(); // after the first position (the engine may have been loading)
          setProgress({ done, total, startedAt });
        },
        controller.signal,
        openings?.book,
        replay.plies.map((p) => p.uci),
      );
      setLines(new Map(evals.flatMap((ev, i) => (ev.pv && ev.pv.length > 1 ? [[fens[i]!, ev.pv] as const] : []))));
      setAnalysis(await onAnalyzed(evals, depth, engineName));
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(t(`errors.${errorCode(err)}`));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const openInAnalysis = () => {
    const g = useGame.getState();
    g.loadPgn(subject.pgn, { meta: { white: subject.white, black: subject.black, result: subject.result, url: subject.url } });
    g.goTo(cursor);
    if (useGame.getState().orientation !== orientation) g.flip();
    navigate('/');
  };

  const clockOf = (side: Side) => {
    const clocks = subject.clocks;
    if (!clocks) return null;
    // Last clock reading of that side at or before the cursor (each side's clock is recorded after its own move).
    const isSide = (i: number) => ((i % 2 === 0) === whiteStarts ? 'white' : 'black') === side;
    for (let i = cursor - 1; i >= 0; i--) if (isSide(i)) return clocks[i] ?? null;
    const first = [0, 1].find(isSide)!;
    return clocks[first] ?? null;
  };
  const top: Side = orientation === 'white' ? 'black' : 'white';
  const bottom: Side = orientation;
  const ply = cursor > 0 ? replay.plies[cursor - 1] : undefined;
  const lastMove = ply ? ([ply.uci.slice(0, 2), ply.uci.slice(2, 4)] as [Key, Key]) : undefined;
  const score = scores[cursor] ?? null;
  const winner = position.mated ? (position.turn === 'white' ? 'black' : 'white') : undefined;
  const current = cursor > 0 ? moves[cursor - 1] : undefined;
  const canShowBest = !!current?.bestBefore && current.bestBefore !== current.uci && SHOW_BEST.has(current.classification);
  const canShowWhy = !!current && SHOW_WHY.has(current.classification) && !position.mated;

  /** The best line from the position before the move, or what the played move allows. */
  const showLine = async (kind: LineKind) => {
    if (!current) return;
    lineAbort.current?.abort();
    const controller = new AbortController();
    lineAbort.current = controller;
    setLineLoading(kind);
    try {
      const before = fens[cursor - 1]!;
      let startFen: string;
      let ucis: string[];
      if (kind === 'best') {
        const best = current.bestBefore!;
        startFen = before;
        const known = lines.get(before);
        if (known?.[0] === best) ucis = known;
        else {
          // Continue from the position after the best move, so the line starts with exactly that move.
          const after = playLine(before, [best]).fens[1];
          ucis = [best, ...(after ? (lines.get(after) ?? (await searchLine(after, controller.signal))) : [])];
        }
      } else {
        startFen = fens[cursor]!;
        ucis = lines.get(startFen) ?? (await searchLine(startFen, controller.signal));
      }
      if (controller.signal.aborted) return;
      setLines((m) => new Map(m).set(startFen, ucis.slice(0, PV_LENGTH)));
      const played = playLine(startFen, ucis);

      let note: string | null = null;
      if (kind === 'why') {
        const moverIsWhite = before.split(' ')[1] === 'w';
        const after = current.evalAfter;
        if (after.type === 'mate' && after.value !== 0 && after.value > 0 !== moverIsWhite) note = t('review.line.mate', { count: Math.abs(after.value) });
        else {
          const lost = (materialBalance(before) - materialBalance(played.fens.at(-1)!)) * (moverIsWhite ? 1 : -1);
          if (lost >= 1) note = t('review.line.loses', { count: lost });
        }
      }
      const first = Math.min(1, played.ucis.length);
      setPreview({ kind, ...played, step: first, revealed: first, score: kind === 'best' ? (scores[cursor - 1] ?? null) : (scores[cursor] ?? null), note });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(t('review.line.failed'));
    } finally {
      if (lineAbort.current === controller) {
        lineAbort.current = null;
        setLineLoading(null);
      }
    }
  };

  const boardFen = preview ? preview.fens[preview.step]! : fen;
  const boardPosition = useMemo(() => {
    const chess = new Chess(boardFen);
    return { turn: chess.turn() === 'w' ? ('white' as const) : ('black' as const), check: chess.isCheck() };
  }, [boardFen]);
  const previewMove = preview && preview.step > 0 ? preview.ucis[preview.step - 1]! : null;

  return (
    <div className="mx-auto grid w-fit items-start gap-4 p-4 lg:grid-cols-[auto_24rem]">
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <EvalBar score={preview ? preview.score : winner ? null : score} winner={preview ? undefined : winner} orientation={orientation} />
          <div>
            <PlayerBar player={subject[top]} side={top} you={subject.you === top} clock={clockOf(top)} />
            <div
              className="board-size review relative"
              data-move-tint={current && !preview ? '' : undefined}
              style={current && !preview ? ({ '--move-tint': `${CLASS_STYLE[current.classification].color}80` } as React.CSSProperties) : undefined}
            >
              <Board
                fen={boardFen}
                orientation={orientation}
                turnColor={boardPosition.turn}
                dests={NO_DESTS}
                lastMove={preview ? (previewMove ? ([previewMove.slice(0, 2), previewMove.slice(2, 4)] as [Key, Key]) : undefined) : lastMove}
                check={boardPosition.check}
                shapes={preview ? [] : shapes}
                viewOnly
                onMove={() => {}}
              />
              {current && ply && !preview && <MoveBadge square={ply.uci.slice(2, 4)} classification={current.classification} orientation={orientation} />}
              {preview?.kind === 'best' && preview.step === 1 && previewMove && (
                <MoveBadge square={previewMove.slice(2, 4)} classification="best" orientation={orientation} />
              )}
            </div>
            <PlayerBar player={subject[bottom]} side={bottom} you={subject.you === bottom} clock={clockOf(bottom)} />
          </div>
        </div>
        <NavButtons
          atStart={nav.atStart}
          atEnd={nav.atEnd}
          onFirst={nav.first}
          onBack={nav.back}
          onForward={nav.forward}
          onLast={nav.last}
          onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
        />
      </div>

      <aside className="flex min-w-0 flex-col gap-3">
        <section className="rounded-lg bg-neutral-800 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">{subject.headline}</span>
            <span className="text-neutral-400">
              {subject.details}
            </span>
            {subject.url && (<a href={subject.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-emerald-400 hover:underline">
              {subject.urlLabel} ↗
            </a>)}
          </div>
          {subject.reason && <div className="text-xs text-neutral-500">{subject.reason}</div>}
        </section>

        {/* Fixed height, always shown: stepping through moves never shifts the panel. */}
        <section className="flex h-[6.5rem] flex-col justify-center gap-1 rounded-lg bg-neutral-800 px-3 text-sm">
          {preview && current ? (
            <>
              <div className="flex min-w-0 items-center gap-2">
                {preview.kind === 'best' ? <ClassIcon c="best" className="h-6 w-6" /> : <ClassIcon c={current.classification} className="h-6 w-6" />}
                <span className="truncate font-semibold" style={{ color: CLASS_STYLE[preview.kind === 'best' ? 'best' : current.classification].color }}>
                  {preview.kind === 'best' ? t('review.line.bestTitle', { move: preview.sans[0] ?? '' }) : t('review.line.whyTitle', { move: current.san })}
                </span>
                {preview.score && <span className="ml-auto shrink-0 font-mono text-xs text-neutral-400">{formatScore(preview.score)}</span>}
                <button type="button" className="shrink-0 px-1 text-neutral-400 hover:text-white" title={t('review.line.close')} aria-label={t('review.line.close')} onClick={closeLine}>
                  ✕
                </button>
              </div>
              <div className="flex h-5 min-w-0 items-center gap-1 overflow-hidden pl-8 text-xs whitespace-nowrap">
                {preview.sans.slice(0, preview.revealed).map((san, k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => stepLine(() => k + 1)}
                    className={`rounded px-0.5 ${k + 1 === preview.step ? 'bg-neutral-600 text-white' : k + 1 < preview.step ? 'text-neutral-200' : 'text-neutral-500'} hover:text-white`}
                  >
                    <span className="text-neutral-500">{moveNumberLabel(preview.fens[0]!, k)}</span>
                    {san}
                  </button>
                ))}
              </div>
              <div className="flex h-5 min-w-0 items-center gap-2 pl-8 text-xs">
                <span className="min-w-0 flex-1 truncate text-neutral-400">
                  {preview.note ?? (preview.revealed >= preview.ucis.length ? t('review.line.stepHint') : '')}
                </span>
                {preview.revealed < preview.ucis.length && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepLine((_, __, revealed) => revealed + 1)}
                      className="shrink-0 rounded bg-neutral-700 px-2 py-0.5 font-semibold hover:bg-neutral-600"
                    >
                      {t('review.line.next')} ›
                    </button>
                    <button
                      type="button"
                      onClick={() => stepLine((_, last) => last)}
                      className="shrink-0 rounded bg-neutral-700 px-2 py-0.5 font-semibold hover:bg-neutral-600"
                    >
                      {t('review.line.whole')} »
                    </button>
                  </>
                )}
              </div>
            </>
          ) : current ? (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <ClassIcon c={current.classification} className="h-6 w-6" />
                <span className="truncate font-semibold" style={{ color: CLASS_STYLE[current.classification].color }}>
                  {t(`review.moveIs.${current.classification}`, { move: current.san })}
                </span>
                <span className="ml-auto shrink-0 font-mono text-xs text-neutral-400">{winner ? '#' : formatScore(current.evalAfter)}</span>
              </div>
              <div className="h-4 truncate pl-8 text-xs text-neutral-400">
                {current.bestBefore && current.bestBefore !== current.uci && current.classification !== 'book'
                  ? t('review.bestWas', { move: pvToSan(fens[cursor - 1]!, [current.bestBefore], 1)[0] ?? current.bestBefore })
                  : ''}
              </div>
              <div className="flex h-7 gap-2 pl-8">
                {canShowBest && (
                  <button
                    type="button"
                    disabled={!!lineLoading || !!progress}
                    onClick={() => showLine('best')}
                    className="rounded bg-neutral-700 px-2 text-xs font-semibold hover:bg-neutral-600 disabled:opacity-50"
                  >
                    {lineLoading === 'best' ? t('review.line.thinking') : `★ ${t('review.line.showBest')}`}
                  </button>
                )}
                {canShowWhy && (
                  <button
                    type="button"
                    disabled={!!lineLoading || !!progress}
                    onClick={() => showLine('why')}
                    className="rounded bg-neutral-700 px-2 text-xs font-semibold hover:bg-neutral-600 disabled:opacity-50"
                    style={{ color: CLASS_STYLE[current.classification].color }}
                  >
                    {lineLoading === 'why' ? t('review.line.thinking') : `? ${t('review.line.showWhy')}`}
                  </button>
                )}
              </div>
            </>
          ) : (
            <span className="text-neutral-500">
              {analysis ? t('review.startHint') : t('review.analyzeHint')}
            </span>
          )}
        </section>

        <OpeningName opening={openings?.openingAt[cursor] ?? null} inBook={openings?.book[cursor]} atStart={cursor === 0} />

        {analysis ? (
          <section className="grid gap-2 rounded-lg bg-neutral-800 p-3 text-sm">
            <EvalGraph scores={scores} classifications={moves.map((m) => m.classification)} cursor={cursor} onSelect={goTo} />
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="text-neutral-400">
                  <th />
                  <th className="font-normal">{subject.white.name}</th>
                  <th className="font-normal">{subject.black.name}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="text-base font-bold">
                  <td className="text-left text-xs font-normal text-neutral-400">{t('review.accuracy')}</td>
                  <td>{formatAccuracy(analysis.accuracy.white)}</td>
                  <td>{formatAccuracy(analysis.accuracy.black)}</td>
                </tr>
                {CLASSIFICATIONS.map((c) => {
                  const count = (side: Side) => moves.filter((m) => m.color === side && m.classification === c).length;
                  return (
                    <tr key={c}>
                      <td className="text-left">
                        <ClassBadge c={c} /> <span className="text-neutral-300">{t(`review.class.${c}`)}</span>
                      </td>
                      <td>{count('white')}</td>
                      <td>{count('black')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {subject.externalAccuracy && (
              <p className="text-xs text-neutral-500">
                {t('review.chesscomAccuracy', { white: formatAccuracy(subject.externalAccuracy.white), black: formatAccuracy(subject.externalAccuracy.black) })}
              </p>
            )}
          </section>
        ) : null}

        <MoveList
          sans={replay.plies.map((p) => p.san)}
          cursor={cursor}
          startFen={replay.startFen}
          onSelect={goTo}
          className="max-h-64 lg:max-h-72"
          annotate={(i) => {
            const c = moves[i]?.classification ?? (openings?.book[i + 1] ? 'book' : null);
            return c && c !== 'best' && c !== 'excellent' && c !== 'good' ? <ClassBadge c={c} /> : null;
          }}
        />


        <section className="grid gap-2 rounded-lg bg-neutral-800 p-3 text-sm">
          {analysis && (
            <p className="text-xs text-neutral-400">
              {t('review.analyzedWith', { depth: analysis.depth, engine: analysis.engine, date: new Date(analysis.createdAt).toLocaleDateString(i18n.resolvedLanguage) })}
            </p>
          )}
          {progress ? (
            <div className="grid gap-1">
              <div className="h-1.5 overflow-hidden rounded bg-neutral-700">
                <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
              <div className="flex items-center text-xs text-neutral-400">
                {engine.status === 'loading'
                  ? t('engine.loading', { percent: Math.round(engine.progress * 100) })
                  : t('review.progress', { done: progress.done, total: progress.total })}
                {progress.done > 3 && (
                  <span className="ml-2 text-neutral-500">
                    {t('review.left', { seconds: Math.max(1, Math.round(((performance.now() - progress.startedAt) / (progress.done - 1)) * (progress.total - progress.done) / 1000)) })}
                  </span>
                )}
                <button type="button" className="ml-auto text-neutral-300 hover:text-white" onClick={() => abortRef.current?.abort()}>
                  {t('review.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-neutral-400">
                {t('review.depth')}
                <select
                  value={reviewDepth}
                  onChange={(e) => updateSettings({ reviewDepth: Number(e.target.value) })}
                  className="rounded bg-neutral-700 px-1 py-1 text-neutral-100"
                >
                  {REVIEW_DEPTHS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <Button className="flex-1" onClick={run}>
                {analysis ? t('review.reanalyze') : t('review.analyze')}
              </Button>
            </div>
          )}
          {error && <Alert kind="error">{error}</Alert>}
          <div className="flex justify-between text-xs">
            {back ? <Link to={back.to} className="text-neutral-400 hover:text-white">← {back.label}</Link> : <span />}
            <button type="button" className="text-emerald-400 hover:underline" onClick={openInAnalysis}>{t('review.openInAnalysis')}</button>
          </div>
        </section>
      </aside>
    </div>
  );
}
