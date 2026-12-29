import { type Puzzle, type PuzzleAttemptResult, type PuzzleOpening, type PuzzleStats, puzzleTagName, type Side } from '@chess/shared';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Alert, Button } from '../../components/ui';
import { ApiError, errorCode } from '../../lib/api';
import { parseUci } from '../../lib/chess';
import { fetchNextPuzzle, fetchPuzzleOpenings, fetchPuzzleStats, savePuzzleAttempt } from '../../lib/training';
import { Counters, Panel } from './parts';
import { TrainerBoard, TrainerLayout, uciShape } from './TrainerBoard';
import { replayLine } from './useLineDrill';

/** Themes that say nothing about the idea (length, phase, source). */
const HIDDEN_THEMES = new Set(['short', 'long', 'veryLong', 'oneMove', 'opening', 'middlegame', 'endgame', 'master', 'masterVsMaster', 'superGM']);
/** "mateIn2" → "mate in 2", "hangingPiece" → "hanging piece". */
const themeName = (t: string) => t.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();

export function PuzzlesTab() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const family = params.get('family') ?? '';
  const opening = params.get('opening') ?? family;
  const [stats, setStats] = useState<PuzzleStats | null>(null);
  const [families, setFamilies] = useState<PuzzleOpening[]>([]);
  const [variations, setVariations] = useState<PuzzleOpening[]>([]);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'none' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPuzzleStats().then(setStats, (err) => setError(t(`errors.${errorCode(err)}`)));
    fetchPuzzleOpenings().then(setFamilies, () => {});
  }, [t]);

  useEffect(() => {
    setVariations([]);
    if (family) fetchPuzzleOpenings(family).then((v) => setVariations(v.filter((x) => x.tag !== family)), () => {});
  }, [family]);

  const load = useCallback(() => {
    setState('loading');
    fetchNextPuzzle(opening || undefined).then(
      (p) => {
        setPuzzle(p);
        setState('ready');
      },
      (err) => {
        if (err instanceof ApiError && err.status === 404) setState('none');
        else {
          setError(t(`errors.${errorCode(err)}`));
          setState('error');
        }
      },
    );
  }, [opening, t]);

  const hasPuzzles = !!stats && stats.available > 0;
  useEffect(() => {
    if (hasPuzzles) load();
  }, [hasPuzzles, load]);

  const onResult = useCallback((r: PuzzleAttemptResult, solved: boolean) => {
    if (r.counted) setStats((s) => (s ? { ...s, rating: r.rating, attempts: s.attempts + 1, solved: s.solved + (solved ? 1 : 0) } : s));
  }, []);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!stats) return <p className="text-sm text-neutral-400">{t('training.loading')}</p>;
  if (stats.available === 0) {
    return (
      <Panel title={t('training.puzzles.emptyTitle')}>
        <p className="text-sm text-neutral-300">{t('training.puzzles.empty')}</p>
        <code className="rounded bg-neutral-900 px-2 py-1 text-xs text-neutral-300">node dist/cli.js import-puzzles</code>
      </Panel>
    );
  }

  const chooser = (
    <Panel
      title={t('training.puzzles.title')}
      right={<span className="shrink-0 text-xs text-neutral-400">{t('training.puzzles.available', { count: stats.available })}</span>}
    >
      <Counters
        items={[
          { label: t('training.puzzles.rating'), value: stats.rating, tone: 'text-emerald-300' },
          { label: t('training.puzzles.solved'), value: stats.solved },
          { label: t('training.puzzles.tried'), value: stats.attempts },
        ]}
      />
      <select
        value={family}
        onChange={(e) => setParams(e.target.value ? { family: e.target.value } : {})}
        className="rounded bg-neutral-900 px-2 py-1.5 text-sm"
      >
        <option value="">{t('training.puzzles.anyOpening')}</option>
        {families.map((f) => (
          <option key={f.tag} value={f.tag}>
            {puzzleTagName(f.tag)} ({f.count})
          </option>
        ))}
      </select>
      {family && variations.length > 0 && (
        <select
          value={opening === family ? '' : opening}
          onChange={(e) => setParams(e.target.value ? { family, opening: e.target.value } : { family })}
          className="rounded bg-neutral-900 px-2 py-1.5 text-sm"
        >
          <option value="">{t('training.puzzles.anyVariation')}</option>
          {variations.map((v) => (
            <option key={v.tag} value={v.tag}>
              {puzzleTagName(v.tag).replace(`${puzzleTagName(family)} `, '')} ({v.count})
            </option>
          ))}
        </select>
      )}
    </Panel>
  );

  if (state === 'ready' && puzzle) return <PuzzleRun key={puzzle.id} puzzle={puzzle} chooser={chooser} onResult={onResult} onNext={load} />;
  return (
    <TrainerLayout board={<TrainerBoard fen={replayLine([]).fens[0]!} orientation="white" interactive={false} onMove={() => {}} />}>
      {chooser}
      <Panel>
        <p className="text-sm text-neutral-400">{state === 'none' ? t('training.puzzles.noneLeft') : t('training.loading')}</p>
      </Panel>
    </TrainerLayout>
  );
}

function PuzzleRun({
  puzzle,
  chooser,
  onResult,
  onNext,
}: {
  puzzle: Puzzle;
  chooser: React.ReactNode;
  onResult: (r: PuzzleAttemptResult, solved: boolean) => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const line = useMemo(() => replayLine(puzzle.moves, puzzle.fen), [puzzle]);
  const solver: Side = puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white';
  const [ply, setPly] = useState(0);
  const [status, setStatus] = useState<'playing' | 'solved' | 'failed'>('playing');
  const [wrong, setWrong] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<PuzzleAttemptResult | null>(null);
  const [showing, setShowing] = useState(false);
  const reported = useRef(false);
  const total = line.moves.length;
  const userTurn = status === 'playing' && ply % 2 === 1 && ply < total;

  const report = useCallback(
    (solved: boolean) => {
      if (reported.current) return;
      reported.current = true;
      savePuzzleAttempt(puzzle.id, solved).then((r) => {
        setResult(r);
        onResult(r, solved);
      }, () => {});
    },
    [puzzle.id, onResult],
  );

  // The opponent's moves: the first one starts the puzzle, the rest answer the solver.
  useEffect(() => {
    if (ply >= total) return;
    if (status === 'playing' && ply % 2 === 0) {
      const timer = setTimeout(() => setPly((p) => p + 1), ply === 0 ? 700 : 400);
      return () => clearTimeout(timer);
    }
  }, [ply, total, status]);

  // "Show solution" plays the rest by itself.
  useEffect(() => {
    if (!showing || ply >= total) return;
    const timer = setTimeout(() => setPly((p) => p + 1), 700);
    return () => clearTimeout(timer);
  }, [showing, ply, total]);

  const play = (uci: string) => {
    if (!userTurn) return;
    const expected = line.moves[ply]!;
    let ok = uci === expected;
    if (!ok && ply === total - 1) {
      // Lichess accepts any mate on the last move.
      try {
        const chess = new Chess(line.fens[ply]!);
        chess.move(parseUci(uci));
        ok = chess.isCheckmate();
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      setRevision((r) => r + 1);
      setWrong(uci);
      setStatus('failed');
      report(false);
      return;
    }
    setWrong(null);
    if (ply + 1 >= total) {
      setPly(ply + 1);
      setStatus('solved');
      report(true);
    } else setPly(ply + 1);
  };

  const finished = status !== 'playing';
  const themes = puzzle.themes.filter((x) => !HIDDEN_THEMES.has(x));
  const shapes = status === 'failed' && !showing && ply < total ? [uciShape(line.moves[ply]!), ...(wrong ? [uciShape(wrong, 'red')] : [])] : [];

  return (
    <TrainerLayout
      board={
        <TrainerBoard
          fen={line.fens[ply]!}
          orientation={solver}
          lastMove={ply > 0 ? line.moves[ply - 1] : null}
          interactive={userTurn}
          shapes={shapes}
          revision={revision}
          onMove={play}
        />
      }
    >
      {chooser}
      <Panel
        title={finished ? t('training.puzzles.ratedAs', { rating: puzzle.rating }) : t('training.puzzles.find', { context: solver })}
      >
        <div className="flex min-h-10 items-center text-sm">
          {status === 'solved' ? (
            <span className="font-semibold text-emerald-400">✓ {t('training.puzzles.solvedIt')}</span>
          ) : status === 'failed' ? (
            <span className="font-semibold text-red-400">✗ {t('training.puzzles.wrong', { move: line.sans[ply] ?? '' })}</span>
          ) : (
            <span className="text-neutral-400">{ply === 0 ? t('training.waiting') : userTurn ? t('training.puzzles.yourMove') : t('training.waiting')}</span>
          )}
        </div>
        {result?.counted && (
          <p className={`text-sm font-semibold ${result.change >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
            {t('training.puzzles.ratingNow', { rating: result.rating, change: `${result.change >= 0 ? '+' : ''}${result.change}` })}
          </p>
        )}
        {finished && themes.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {themes.map((th) => (
              <span key={th} className="rounded bg-neutral-700 px-1.5 py-0.5 text-xs text-neutral-300">
                {themeName(th)}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {finished && <Button onClick={onNext}>{t('training.puzzles.next')}</Button>}
          {status === 'failed' && !showing && (
            <Button variant="secondary" onClick={() => setShowing(true)}>
              {t('training.puzzles.showSolution')}
            </Button>
          )}
          {!finished && (
            <Button variant="secondary" onClick={onNext}>
              {t('training.skip')}
            </Button>
          )}
          {finished && puzzle.gameUrl && (
            <a href={puzzle.gameUrl} target="_blank" rel="noreferrer" className="ml-auto text-xs text-neutral-400 hover:text-white">
              {t('training.puzzles.game')} ↗
            </a>
          )}
        </div>
      </Panel>
    </TrainerLayout>
  );
}
