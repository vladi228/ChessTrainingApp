import {
  bookReplies,
  deckLines,
  defaultDeckColor,
  isLearned,
  lineKey,
  type NextLine,
  type OpeningLine,
  pickNextLine,
  type Side,
  type TrainingCard,
  type TrainingDeck,
} from '@chess/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { OpeningName } from '../../components/OpeningName';
import { Alert, Button } from '../../components/ui';
import { errorCode } from '../../lib/api';
import { useOpeningBook } from '../../lib/openings';
import { cardMap, fetchCards, fetchDecks, type OpeningLines, resetDeck, saveResult, useOpeningLines } from '../../lib/training';
import { Counters, FeedbackLine, MoveTrail, NextReview, Panel, SideBadge } from './parts';
import { OpeningPage } from './OpeningPage';
import { TrainerBoard, TrainerLayout, uciShape } from './TrainerBoard';
import { replayLine, useLineDrill } from './useLineDrill';

/** Shown before anything is typed in the search (only those the data has). */
const POPULAR = [
  'Italian Game',
  'Ruy Lopez',
  'Scotch Game',
  'Vienna Game',
  "King's Gambit",
  'Sicilian Defense',
  'French Defense',
  'Caro-Kann Defense',
  'Scandinavian Defense',
  'Pirc Defense',
  "Queen's Gambit Declined",
  "Queen's Gambit Accepted",
  'Slav Defense',
  "King's Indian Defense",
  'Nimzo-Indian Defense',
  'Grünfeld Defense',
  'Dutch Defense',
  'English Opening',
  'London System',
  'Petrov\'s Defense',
];

const isSide = (v: string | null): v is Side => v === 'white' || v === 'black';

export function OpeningsTab() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const data = useOpeningLines();
  const deck = params.get('deck');
  const color = params.get('color');

  if (!data) return <p className="text-sm text-neutral-400">{t('training.loading')}</p>;
  if (deck && data.catalog.some((d) => d.name === deck)) {
    // With a side: the drill. Without (the list, the analysis board): the opening's own page.
    if (isSide(color)) return <OpeningDrill key={`${deck}|${color}`} data={data} deck={deck} color={color} onExit={() => setParams({ deck })} />;
    return (
      <OpeningPage
        key={deck}
        data={data}
        deck={deck}
        onOpen={(name) => setParams({ deck: name })}
        onTrain={(side) => setParams({ deck, color: side })}
        onBack={() => setParams({})}
      />
    );
  }
  return <OpeningPicker data={data} onOpen={(name) => setParams({ deck: name })} onPick={(name, side) => setParams({ deck: name, color: side })} />;
}

function OpeningPicker({ data, onOpen, onPick }: { data: OpeningLines; onOpen: (deck: string) => void; onPick: (deck: string, color: Side) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [decks, setDecks] = useState<TrainingDeck[] | null>(null);
  useEffect(() => {
    fetchDecks()
      .then((d) => setDecks(d.filter((x) => x.kind === 'opening')))
      .catch(() => setDecks([]));
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const byName = new Map(data.catalog.map((d) => [d.name, d]));
      return POPULAR.flatMap((n) => byName.get(n) ?? []);
    }
    return data.catalog
      .filter((d) => d.name.toLowerCase().includes(q) || d.eco.toLowerCase() === q)
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) || b.lines - a.lines)
      .slice(0, 40);
  }, [data, query]);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <Panel title={t('training.openings.choose')}>
        <p className="text-sm text-neutral-400">{t('training.openings.intro')}</p>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('training.openings.search')}
          className="rounded bg-neutral-900 px-3 py-2 text-sm outline-none ring-emerald-600 focus:ring-2"
          autoFocus
        />
        {!query && <h3 className="mt-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{t('training.openings.popular')}</h3>}
        <ul className="divide-y divide-neutral-700/60">
          {results.map((d) => {
            const side = defaultDeckColor(data.lines, d.name);
            return (
              <li key={d.name} className="flex items-center gap-2 py-1.5">
                <span className="w-9 shrink-0 font-mono text-xs text-neutral-400">{d.eco}</span>
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm hover:text-emerald-300" onClick={() => onOpen(d.name)}>
                  {d.name}
                </button>
                <span className="shrink-0 text-xs text-neutral-500">{t('training.openings.lines', { count: d.lines })}</span>
                {(['white', 'black'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={t('training.openings.playAs', { context: c })}
                    onClick={() => onPick(d.name, c)}
                    className={`shrink-0 rounded px-2 py-0.5 text-xs ${c === side ? 'bg-emerald-700 font-semibold hover:bg-emerald-600' : 'bg-neutral-700 hover:bg-neutral-600'}`}
                  >
                    {t(`training.side.${c}`)}
                  </button>
                ))}
              </li>
            );
          })}
          {!results.length && <li className="py-2 text-sm text-neutral-500">{t('training.openings.nothingFound')}</li>}
        </ul>
      </Panel>

      <Panel title={t('training.openings.mine')}>
        {decks === null ? (
          <p className="text-sm text-neutral-500">{t('training.loading')}</p>
        ) : decks.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('training.openings.noneYet')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {decks.map((d) => (
              <li key={`${d.deck}|${d.color}`}>
                <button
                  type="button"
                  onClick={() => onPick(d.deck, d.color)}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-neutral-700"
                >
                  <SideBadge side={d.color} />
                  <span className="min-w-0 flex-1 truncate text-sm">{d.deck}</span>
                  {d.due > 0 && <span className="shrink-0 rounded bg-amber-700/70 px-1.5 text-xs font-semibold">{t('training.dueCount', { count: d.due })}</span>}
                  <span className="shrink-0 text-xs text-neutral-400">
                    {d.learned}/{d.cards}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function OpeningDrill({ data, deck, color, onExit }: { data: OpeningLines; deck: string; color: Side; onExit: () => void }) {
  const { t } = useTranslation();
  const lines = useMemo(() => deckLines(data.lines, deck, color), [data, deck, color]);
  const [cards, setCards] = useState<Map<string, TrainingCard> | null>(null);
  const [current, setCurrent] = useState<NextLine | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    fetchCards('opening', deck, color)
      .then((list) => {
        const map = cardMap(list);
        setCards(map);
        setCurrent(pickNextLine(lines, map, new Date()));
      })
      .catch((err) => setError(t(`errors.${errorCode(err)}`)));
  }, [deck, color, lines, t]);

  const next = useCallback(() => {
    if (!cards) return;
    setCurrent((cur) => pickNextLine(lines, cards, new Date(), cur ? lineKey(cur.line) : undefined));
    setAttempt((a) => a + 1);
  }, [cards, lines]);

  const record = useCallback(
    async (line: OpeningLine, clean: boolean) => {
      try {
        const card = await saveResult({ kind: 'opening', deck, key: lineKey(line), color }, clean);
        setCards((m) => new Map(m).set(card.key, card));
        return card;
      } catch (err) {
        setError(t(`errors.${errorCode(err)}`));
        return null;
      }
    },
    [deck, color, t],
  );

  const reset = async () => {
    setConfirmReset(false);
    await resetDeck('opening', deck, color).catch(() => {});
    const empty = new Map<string, TrainingCard>();
    setCards(empty);
    setCurrent(pickNextLine(lines, empty, new Date()));
    setAttempt((a) => a + 1);
  };

  const now = Date.now();
  const stats = useMemo(() => {
    const keys = new Set(lines.map(lineKey));
    const seen = cards ? [...cards.values()].filter((c) => keys.has(c.key)) : [];
    return {
      total: lines.length,
      fresh: lines.length - seen.length,
      due: seen.filter((c) => Date.parse(c.dueAt) <= now).length,
      learned: seen.filter(isLearned).length,
    };
  }, [lines, cards, now]);

  const header = (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <SideBadge side={color} />
          <span className="truncate">{deck}</span>
        </span>
      }
      right={
        <button type="button" className="shrink-0 text-xs text-neutral-400 hover:text-white" onClick={onExit}>
          {t('training.openings.change')}
        </button>
      }
    >
      <Counters
        items={[
          { label: t('training.stats.lines'), value: stats.total },
          { label: t('training.stats.new'), value: stats.fresh, tone: 'text-sky-300' },
          { label: t('training.stats.due'), value: stats.due, tone: 'text-amber-300' },
          { label: t('training.stats.learned'), value: stats.learned, tone: 'text-emerald-300' },
        ]}
      />
      <div className="flex items-center gap-2 text-xs">
        {confirmReset ? (
          <>
            <span className="text-neutral-300">{t('training.resetConfirm')}</span>
            <button type="button" className="rounded bg-red-900/70 px-2 py-0.5 hover:bg-red-800" onClick={reset}>
              {t('training.resetYes')}
            </button>
            <button type="button" className="text-neutral-400 hover:text-white" onClick={() => setConfirmReset(false)}>
              {t('training.cancel')}
            </button>
          </>
        ) : (
          <button type="button" className="text-neutral-500 hover:text-neutral-200" onClick={() => setConfirmReset(true)}>
            {t('training.reset')}
          </button>
        )}
      </div>
    </Panel>
  );

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!cards) return <p className="text-sm text-neutral-400">{t('training.loading')}</p>;
  if (!current) {
    return (
      <TrainerLayout board={<TrainerBoard fen={replayLine([]).fens[0]!} orientation={color} interactive={false} onMove={() => {}} />}>
        {header}
        <Panel>
          <p className="text-sm text-neutral-400">{t('training.openings.noLines')}</p>
        </Panel>
      </TrainerLayout>
    );
  }
  return (
    <OpeningRun
      key={`${lineKey(current.line)}#${attempt}`}
      line={current.line}
      reason={current.reason}
      lines={lines}
      color={color}
      header={header}
      onRecord={record}
      onNext={next}
      onRetry={() => setAttempt((a) => a + 1)}
    />
  );
}

function OpeningRun({
  line,
  reason,
  lines,
  color,
  header,
  onRecord,
  onNext,
  onRetry,
}: {
  line: OpeningLine;
  reason: NextLine['reason'];
  lines: OpeningLine[];
  color: Side;
  header: React.ReactNode;
  onRecord: (line: OpeningLine, clean: boolean) => Promise<TrainingCard | null>;
  onNext: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<TrainingCard | null>(null);
  const accept = useCallback((played: readonly string[], uci: string) => bookReplies(lines, played).has(uci), [lines]);
  const drill = useLineDrill({
    moves: line.moves,
    color,
    accept,
    onDone: (clean) => void onRecord(line, clean).then(setSaved),
  });

  const book = useOpeningBook();
  const fens = useMemo(() => replayLine(line.moves).fens, [line]);
  const opening = useMemo(() => (book ? book.classify(fens.slice(0, drill.ply + 1)).openingAt[drill.ply] ?? null : null), [book, fens, drill.ply]);

  // Keys: H = hint, Enter = next line when done.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'h') drill.hint();
      if (e.key === 'Enter' && drill.done) onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drill, onNext]);

  const fb = drill.feedback;
  const shapes = fb && (fb.kind === 'wrong' || fb.kind === 'hint') && drill.userTurn ? [uciShape(fb.expected)] : [];

  return (
    <TrainerLayout
      board={
        <TrainerBoard
          fen={drill.fen}
          orientation={color}
          lastMove={drill.lastMove}
          interactive={drill.userTurn}
          shapes={shapes}
          revision={drill.revision}
          onMove={drill.play}
        />
      }
    >
      {header}
      <Panel>
        <OpeningName opening={opening} atStart={drill.ply === 0} bare />
        <MoveTrail sans={drill.sans} />
        {drill.done ? (
          <>
            <div className={`text-sm font-semibold ${drill.clean ? 'text-emerald-400' : 'text-amber-300'}`}>
              {drill.clean ? `✓ ${t('training.openings.doneClean')}` : t('training.openings.doneMistakes', { count: drill.mistakes })}
            </div>
            <p className="text-xs text-neutral-400">
              {line.eco} · {line.name}
            </p>
            {saved && <NextReview card={saved} />}
            <div className="flex gap-2">
              <Button onClick={onNext}>{t('training.nextLine')} ↵</Button>
              {!drill.clean && (
                <Button variant="secondary" onClick={onRetry}>
                  {t('training.again')}
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            <FeedbackLine
              feedback={fb}
              idle={drill.userTurn ? t('training.yourMove', { context: color }) : t('training.waiting')}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={drill.hint} disabled={!drill.userTurn}>
                💡 {t('training.hint')}
              </Button>
              <Button variant="secondary" onClick={onNext}>
                {t('training.skip')}
              </Button>
              <span className="ml-auto text-xs text-neutral-500">{t(`training.reason.${reason}`)}</span>
            </div>
          </>
        )}
      </Panel>
    </TrainerLayout>
  );
}
