import {
  type AnalysisMove,
  type Classification,
  CLASSIFICATIONS,
  formatScore,
  type GameAnalysis,
  type GameDetail,
  type Score,
  type Side,
} from '@chess/shared';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { OpeningName } from '../../components/OpeningName';
import { Alert, Button } from '../../components/ui';
import { analyzeGame, useEngineState } from '../../engine/engineStore';
import { api, errorCode } from '../../lib/api';
import { parseUci, pvToSan } from '../../lib/chess';
import { CLASS_STYLE } from '../../lib/classification';
import { formatAccuracy, formatTimeControl } from '../../lib/format';
import { useOpeningBook } from '../../lib/openings';
import { useSettings } from '../../lib/settings';
import { EvalBar } from '../analysis/EvalBar';
import { useGame } from '../analysis/gameStore';
import { MoveList } from '../analysis/MoveList';
import { Board } from '../board/Board';
import { EvalGraph } from './EvalGraph';

const DEPTHS = [12, 14, 16, 18, 20, 22, 24, 26];
const iconBtn = 'flex-1 rounded bg-neutral-700 py-2 text-lg leading-none hover:bg-neutral-600 disabled:opacity-40';
const NO_DESTS = new Map<Key, Key[]>();

function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 100)) / 10;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = total < 20 ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function ClassBadge({ c }: { c: Classification }) {
  return <span className={`text-xs font-bold ${CLASS_STYLE[c].text}`}>{CLASS_STYLE[c].symbol}</span>;
}

function PlayerBar({ game, side, clock }: { game: GameDetail; side: Side; clock: number | null }) {
  const { t } = useTranslation();
  const p = game[side];
  return (
    <div className="flex items-center gap-2 py-1 text-sm">
      <span className={`h-3 w-3 rounded-sm border border-neutral-500 ${side === 'white' ? 'bg-neutral-100' : 'bg-neutral-950'}`} />
      <span className="font-semibold">{p.name}</span>
      <span className="text-neutral-400">({p.rating ?? '?'})</span>
      {game.myColor === side && <span className="text-xs text-emerald-400">{t('review.you')}</span>}
      {clock !== null && <span className="ml-auto rounded bg-neutral-800 px-2 py-0.5 font-mono">{formatClock(clock)}</span>}
    </div>
  );
}

export function GameReviewPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const reviewDepth = useSettings((s) => s.reviewDepth);
  const updateSettings = useSettings((s) => s.update);
  const engine = useEngineState();

  const [data, setData] = useState<{ game: GameDetail; analysis: GameAnalysis | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [orientation, setOrientation] = useState<Side>('white');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    api<{ game: GameDetail; analysis: GameAnalysis | null }>(`/games/${id}`)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setOrientation(d.game.myColor);
        setCursor(0);
      })
      .catch((err) => alive && setError(t(`errors.${errorCode(err)}`)));
    return () => {
      alive = false;
    };
  }, [id, t]);

  // Leaving the page cancels a running analysis.
  useEffect(() => () => abortRef.current?.abort(), []);

  const replay = useMemo(() => {
    if (!data) return null;
    const chess = new Chess();
    chess.loadPgn(data.game.pgn);
    const history = chess.history({ verbose: true });
    const startFen = history[0]?.before ?? chess.fen();
    return { startFen, plies: history.map((m) => ({ san: m.san, uci: m.lan, fen: m.after })) };
  }, [data]);

  const book = useOpeningBook();
  const fens = useMemo(() => (replay ? [replay.startFen, ...replay.plies.map((p) => p.fen)] : []), [replay]);
  const openings = useMemo(() => (book && fens.length ? book.classify(fens) : null), [book, fens]);

  const analysis = data?.analysis ?? null;
  const moves: AnalysisMove[] = analysis?.moves ?? [];
  const scores: Score[] = analysis ? [analysis.startEval, ...moves.map((m) => m.evalAfter)] : [];
  const plyCount = replay?.plies.length ?? 0;
  const fen = fens[cursor] ?? fens[0] ?? '';

  const goTo = useCallback((c: number) => setCursor(Math.max(0, Math.min(plyCount, c))), [plyCount]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const actions: Record<string, () => void> = {
        ArrowLeft: () => setCursor((c) => Math.max(0, c - 1)),
        ArrowRight: () => setCursor((c) => Math.min(plyCount, c + 1)),
        ArrowUp: () => setCursor(0),
        ArrowDown: () => setCursor(plyCount),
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
  }, [plyCount]);

  const position = useMemo(() => {
    if (!fen) return null;
    const chess = new Chess(fen);
    return { turn: chess.turn() === 'w' ? ('white' as const) : ('black' as const), check: chess.isCheck(), mated: chess.isCheckmate(), chess };
  }, [fen]);

  // Best move in the current position (= what the engine wanted instead of the next move).
  const bestHere = analysis ? (cursor === 0 ? analysis.startBest : (moves[cursor]?.bestBefore ?? null)) : null;
  const shapes = useMemo<DrawShape[]>(() => {
    if (!bestHere) return [];
    const { from, to } = parseUci(bestHere);
    return [{ orig: from, dest: to, brush: 'paleBlue' }];
  }, [bestHere]);

  const run = async () => {
    if (!replay || !data) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setProgress({ done: 0, total: fens.length });
    try {
      const { evals, engine: engineName } = await analyzeGame(fens, reviewDepth, (done, total) => setProgress({ done, total }), controller.signal);
      const saved = await api<{ game: GameDetail; analysis: GameAnalysis }>(`/games/${data.game.id}/analysis`, {
        method: 'PUT',
        body: { depth: reviewDepth, engine: engineName, evals },
      });
      setData(saved);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(t(`errors.${errorCode(err)}`));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const openInAnalysis = () => {
    if (!data) return;
    const g = useGame.getState();
    const { game } = data;
    g.loadPgn(game.pgn, {
      meta: { white: game.white, black: game.black, result: game.result === 'draw' ? '1/2-1/2' : (game.result === 'win') === (game.myColor === 'white') ? '1-0' : '0-1', url: game.url },
    });
    g.goTo(cursor);
    if (g.orientation !== orientation) g.flip();
    navigate('/');
  };

  if (error && !data) return <div className="mx-auto max-w-xl p-4"><Alert kind="error">{error}</Alert></div>;
  if (!data || !replay || !position) return <p className="p-4 text-sm text-neutral-400">{t('review.loading')}</p>;

  const { game } = data;
  const clockOf = (side: Side) => {
    if (!game.clocks) return null;
    // Last clock reading of that side at or before the cursor (each side's clock is recorded after its own move).
    const firstPlyOfSide = side === 'white' ? 0 : 1;
    for (let i = cursor - 1; i >= 0; i--) if (i % 2 === firstPlyOfSide) return game.clocks[i] ?? null;
    return game.clocks[firstPlyOfSide] ?? null;
  };
  const top: Side = orientation === 'white' ? 'black' : 'white';
  const bottom: Side = orientation;
  const ply = cursor > 0 ? replay.plies[cursor - 1] : undefined;
  const lastMove = ply ? ([ply.uci.slice(0, 2), ply.uci.slice(2, 4)] as [Key, Key]) : undefined;
  const score = scores[cursor] ?? null;
  const winner = position.mated ? (position.turn === 'white' ? 'black' : 'white') : undefined;
  const current = cursor > 0 ? moves[cursor - 1] : undefined;
  const date = new Date(game.playedAt).toLocaleString(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto grid w-fit items-start gap-4 p-4 lg:grid-cols-[auto_24rem]">
      <div className="flex gap-2">
        <EvalBar score={winner ? null : score} winner={winner} orientation={orientation} />
        <div>
          <PlayerBar game={game} side={top} clock={clockOf(top)} />
          <div className="board-size review relative">
            <Board
              fen={fen}
              orientation={orientation}
              turnColor={position.turn}
              dests={NO_DESTS}
              lastMove={lastMove}
              check={position.check}
              shapes={shapes}
              viewOnly
              onMove={() => {}}
            />
          </div>
          <PlayerBar game={game} side={bottom} clock={clockOf(bottom)} />
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-3">
        <section className="rounded-lg bg-neutral-800 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">{t(`games.values.result.${game.result}`)}</span>
            <span className="text-neutral-400">
              {t(`games.values.timeClass.${game.timeClass}`)} {formatTimeControl(game.timeControl)} · {date}
            </span>
            <a href={game.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-emerald-400 hover:underline">
              Chess.com ↗
            </a>
          </div>
          {game.resultReason && <div className="text-xs text-neutral-500">{t(`review.reason.${game.resultReason}`, { defaultValue: game.resultReason })}</div>}
        </section>

        <OpeningName opening={openings?.openingAt[cursor] ?? null} inBook={openings?.book[cursor]} atStart={cursor === 0} />

        {analysis ? (
          <section className="grid gap-2 rounded-lg bg-neutral-800 p-3 text-sm">
            <EvalGraph scores={scores} classifications={moves.map((m) => m.classification)} cursor={cursor} onSelect={goTo} />
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="text-neutral-400">
                  <th />
                  <th className="font-normal">{game.white.name}</th>
                  <th className="font-normal">{game.black.name}</th>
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
            {game.chesscomAccuracy && (
              <p className="text-xs text-neutral-500">
                {t('review.chesscomAccuracy', { white: formatAccuracy(game.chesscomAccuracy.white), black: formatAccuracy(game.chesscomAccuracy.black) })}
              </p>
            )}
          </section>
        ) : null}

        {current && (
          <section className="rounded-lg bg-neutral-800 p-3 text-sm">
            <div className="flex items-center gap-2">
              <ClassBadge c={current.classification} />
              <span>{t(`review.moveIs.${current.classification}`, { move: current.san })}</span>
              <span className="ml-auto font-mono text-xs text-neutral-400">{winner ? '#' : formatScore(current.evalAfter)}</span>
            </div>
            {current.bestBefore && current.bestBefore !== current.uci && current.classification !== 'book' && (
              <div className="mt-1 text-xs text-neutral-400">
                {t('review.bestWas', { move: pvToSan(fens[cursor - 1]!, [current.bestBefore], 1)[0] ?? current.bestBefore })}
              </div>
            )}
          </section>
        )}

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

        <div className="flex gap-1">
          <button type="button" className={iconBtn} title={t('board.first')} onClick={() => goTo(0)} disabled={cursor === 0}>⏮</button>
          <button type="button" className={iconBtn} title={t('board.back')} onClick={() => goTo(cursor - 1)} disabled={cursor === 0}>◀</button>
          <button type="button" className={iconBtn} title={t('board.forward')} onClick={() => goTo(cursor + 1)} disabled={cursor === plyCount}>▶</button>
          <button type="button" className={iconBtn} title={t('board.last')} onClick={() => goTo(plyCount)} disabled={cursor === plyCount}>⏭</button>
          <button type="button" className={iconBtn} title={t('board.flip')} onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>⇅</button>
        </div>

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
                <button type="button" className="ml-auto text-neutral-300 hover:text-white" onClick={() => abortRef.current?.abort()}>
                  {t('review.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-neutral-400">
                {t('settings.depth')}
                <select value={reviewDepth} onChange={(e) => updateSettings({ reviewDepth: Number(e.target.value) })} className="rounded bg-neutral-700 px-1 py-1 text-neutral-100">
                  {DEPTHS.map((d) => (
                    <option key={d} value={d}>{d}</option>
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
            <Link to="/games" className="text-neutral-400 hover:text-white">← {t('review.back')}</Link>
            <button type="button" className="text-emerald-400 hover:underline" onClick={openInAnalysis}>{t('review.openInAnalysis')}</button>
          </div>
        </section>
      </aside>
    </div>
  );
}
