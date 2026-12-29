import { isLearned, type Language, type TrainingCard, TRAP_DECK, type Trap, TRAPS, trapMoves } from '@chess/shared';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { OpeningName } from '../../components/OpeningName';
import { Button } from '../../components/ui';
import { useOpeningBook } from '../../lib/openings';
import { cardMap, fetchCards, saveResult } from '../../lib/training';
import { NavButtons } from '../board/NavButtons';
import { FeedbackLine, MoveTrail, NextReview, Panel, SideBadge } from './parts';
import { TrainerBoard, TrainerLayout, uciShape } from './TrainerBoard';
import { replayLine, useLineDrill } from './useLineDrill';

/** The trap's line in UCI (the data is SAN, for people). */
function trapLine(trap: Trap): string[] {
  const chess = new Chess();
  return trapMoves(trap).map((san) => chess.move(san).lan);
}

const lang = (l: string | undefined): Language => (l === 'ru' ? 'ru' : 'en');

function useTrapCards() {
  const [cards, setCards] = useState<Map<string, TrainingCard> | null>(null);
  useEffect(() => {
    fetchCards('trap', TRAP_DECK)
      .then((c) => setCards(cardMap(c)))
      .catch(() => setCards(new Map()));
  }, []);
  return [cards, setCards] as const;
}

function TrapStatus({ card }: { card: TrainingCard | undefined }) {
  const { t } = useTranslation();
  if (!card) return <span className="text-xs text-sky-300">{t('training.stats.new')}</span>;
  if (Date.parse(card.dueAt) <= Date.now()) return <span className="text-xs text-amber-300">{t('training.stats.due')}</span>;
  if (isLearned(card)) return <span className="text-xs text-emerald-300">✓ {t('training.stats.learned')}</span>;
  return <span className="text-xs text-neutral-400">{t('training.stats.seen')}</span>;
}

export function TrapsTab() {
  const { t, i18n } = useTranslation();
  const [cards] = useTrapCards();
  const book = useOpeningBook();
  const openings = useMemo(() => {
    if (!book) return new Map<string, string>();
    return new Map(
      TRAPS.map((trap) => {
        const fens = replayLine(trapLine(trap)).fens;
        return [trap.id, book.classify(fens.slice(0, trap.mistake + 1)).openingAt[trap.mistake]?.name ?? ''];
      }),
    );
  }, [book]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-400">{t('training.traps.intro')}</p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {TRAPS.map((trap) => (
          <li key={trap.id}>
            <Link to={trap.id} className="flex h-full flex-col gap-1 rounded-lg bg-neutral-800 p-3 hover:bg-neutral-700">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold">{trap.name[lang(i18n.resolvedLanguage)]}</span>
                <SideBadge side={trap.side} />
              </span>
              <span className="truncate text-xs text-neutral-400">{openings.get(trap.id) || '\u00a0'}</span>
              <span className="flex items-center justify-between text-xs text-neutral-500">
                {t('training.traps.moves', { count: Math.ceil(trapMoves(trap).length / 2) })}
                {cards && <TrapStatus card={cards.get(trap.id)} />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One trap's page; a fresh state for each trap. */
export function TrapPage() {
  const { id } = useParams();
  return <TrapView key={id} id={id} />;
}

function TrapView({ id }: { id: string | undefined }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const index = TRAPS.findIndex((x) => x.id === id);
  const trap = TRAPS[index];
  const [cards, setCards] = useTrapCards();
  const [mode, setMode] = useState<'learn' | 'practice'>('learn');
  const [attempt, setAttempt] = useState(0);
  const moves = useMemo(() => (trap ? trapLine(trap) : []), [trap]);
  const card = trap ? cards?.get(trap.id) : undefined;

  // A trap seen before opens in practice mode (decided once, when the cards arrive).
  const modeChosen = useRef(false);
  useEffect(() => {
    if (!cards || modeChosen.current) return;
    modeChosen.current = true;
    if (card) setMode('practice');
  }, [cards, card]);

  if (!trap) {
    return (
      <p className="text-sm text-neutral-400">
        {t('training.traps.notFound')}{' '}
        <Link to=".." relative="path" className="text-emerald-400 hover:underline">
          {t('training.traps.all')}
        </Link>
      </p>
    );
  }
  const l = lang(i18n.resolvedLanguage);
  const nextTrap = TRAPS[(index + 1) % TRAPS.length]!;

  const header = (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <SideBadge side={trap.side} />
          <span className="truncate">{trap.name[l]}</span>
        </span>
      }
      right={
        <Link to=".." relative="path" className="shrink-0 text-xs text-neutral-400 hover:text-white">
          {t('training.traps.all')}
        </Link>
      }
    >
      <div className="flex overflow-hidden rounded border border-neutral-700 text-sm">
        {(['learn', 'practice'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              setAttempt((a) => a + 1);
            }}
            className={`flex-1 px-3 py-1.5 ${mode === m ? 'bg-neutral-600 font-semibold' : 'hover:bg-neutral-700'}`}
          >
            {t(`training.traps.${m}`)}
          </button>
        ))}
      </div>
    </Panel>
  );

  const onNextTrap = () => navigate(`../${nextTrap.id}`, { relative: 'path' });

  return mode === 'learn' ? (
    <TrapLearn key={`${trap.id}#${attempt}`} trap={trap} moves={moves} header={header} onPractice={() => setMode('practice')} />
  ) : (
    <TrapPractice
      key={`${trap.id}#${attempt}`}
      trap={trap}
      moves={moves}
      header={header}
      onSaved={(c) => setCards((m) => new Map(m).set(c.key, c))}
      onRetry={() => setAttempt((a) => a + 1)}
      onNextTrap={onNextTrap}
    />
  );
}

function TrapLearn({ trap, moves, header, onPractice }: { trap: Trap; moves: string[]; header: React.ReactNode; onPractice: () => void }) {
  const { t, i18n } = useTranslation();
  const line = useMemo(() => replayLine(moves), [moves]);
  const [ply, setPly] = useState(0);
  const [orientation, setOrientation] = useState(trap.side);
  const book = useOpeningBook();
  const opening = useMemo(() => (book ? book.classify(line.fens.slice(0, ply + 1)).openingAt[ply] ?? null : null), [book, line, ply]);
  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(line.moves.length, p))), [line]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k: Record<string, () => void> = { ArrowLeft: () => go(ply - 1), ArrowRight: () => go(ply + 1), ArrowUp: () => go(0), ArrowDown: () => go(line.moves.length) };
      if (k[e.key]) {
        e.preventDefault();
        k[e.key]!();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, ply, line]);

  const atMistake = ply === trap.mistake + 1;
  const atEnd = ply === line.moves.length;
  const last = ply > 0 ? line.moves[ply - 1]! : null;
  const badge = last && atMistake ? { square: last.slice(2, 4), classification: 'blunder' as const } : last && atEnd ? { square: last.slice(2, 4), classification: 'best' as const } : null;

  return (
    <TrainerLayout
      board={
        <>
          <TrainerBoard fen={line.fens[ply]!} orientation={orientation} lastMove={last} interactive={false} badge={badge} onMove={() => {}} />
          <NavButtons
            atStart={ply === 0}
            atEnd={atEnd}
            onFirst={() => go(0)}
            onBack={() => go(ply - 1)}
            onForward={() => go(ply + 1)}
            onLast={() => go(line.moves.length)}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />
        </>
      }
    >
      {header}
      <Panel>
        <OpeningName opening={opening} atStart={ply === 0} bare />
        <MoveTrail sans={line.sans} highlight={trap.mistake} />
        <div className="min-h-16 text-sm">
          {ply <= trap.mistake ? (
            <span className="text-neutral-400">{t('training.traps.learnHint', { context: trap.side })}</span>
          ) : (
            <span className={atMistake ? 'text-red-300' : 'text-neutral-200'}>{trap.idea[lang(i18n.resolvedLanguage)]}</span>
          )}
        </div>
        <Button onClick={onPractice}>{t('training.traps.practiceNow')}</Button>
      </Panel>
    </TrainerLayout>
  );
}

function TrapPractice({
  trap,
  moves,
  header,
  onSaved,
  onRetry,
  onNextTrap,
}: {
  trap: Trap;
  moves: string[];
  header: React.ReactNode;
  onSaved: (card: TrainingCard) => void;
  onRetry: () => void;
  onNextTrap: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [saved, setSaved] = useState<TrainingCard | null>(null);
  const drill = useLineDrill({
    moves,
    color: trap.side,
    onDone: (clean) =>
      void saveResult({ kind: 'trap', deck: TRAP_DECK, key: trap.id, color: trap.side }, clean)
        .then((c) => {
          setSaved(c);
          onSaved(c);
        })
        .catch(() => {}),
  });
  const fb = drill.feedback;
  const shapes = fb && (fb.kind === 'wrong' || fb.kind === 'hint') && drill.userTurn ? [uciShape(fb.expected)] : [];
  const mistakeShown = drill.ply === trap.mistake + 1;

  return (
    <TrainerLayout
      board={
        <TrainerBoard
          fen={drill.fen}
          orientation={trap.side}
          lastMove={drill.lastMove}
          interactive={drill.userTurn}
          shapes={shapes}
          revision={drill.revision}
          badge={mistakeShown && drill.lastMove ? { square: drill.lastMove.slice(2, 4), classification: 'blunder' } : null}
          onMove={drill.play}
        />
      }
    >
      {header}
      <Panel>
        <MoveTrail sans={drill.sans} highlight={drill.ply > trap.mistake ? trap.mistake : undefined} />
        {drill.done ? (
          <>
            <div className={`text-sm font-semibold ${drill.clean ? 'text-emerald-400' : 'text-amber-300'}`}>
              {drill.clean ? `✓ ${t('training.traps.doneClean')}` : t('training.openings.doneMistakes', { count: drill.mistakes })}
            </div>
            <p className="text-sm text-neutral-200">{trap.idea[lang(i18n.resolvedLanguage)]}</p>
            {saved && <NextReview card={saved} />}
            <div className="flex gap-2">
              <Button onClick={onNextTrap}>{t('training.traps.next')}</Button>
              <Button variant="secondary" onClick={onRetry}>
                {t('training.again')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <FeedbackLine
              feedback={mistakeShown && drill.userTurn && (!fb || fb.kind === 'good') ? null : fb}
              idle={mistakeShown ? t('training.traps.punish') : drill.userTurn ? t('training.yourMove', { context: trap.side }) : t('training.waiting')}
            />
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={drill.hint} disabled={!drill.userTurn}>
                💡 {t('training.hint')}
              </Button>
            </div>
          </>
        )}
      </Panel>
    </TrainerLayout>
  );
}
