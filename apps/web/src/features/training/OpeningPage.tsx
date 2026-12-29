import {
  bookMoves,
  deckLines,
  deckPuzzleTags,
  deckStart,
  deckTraps,
  deckVariations,
  defaultDeckColor,
  type Language,
  openingIdeas,
  positionName,
  puzzleTagName,
  type Side,
  type TrainingDeck,
  trapMoves,
} from '@chess/shared';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { fetchDecks, fetchPuzzleOpenings, type OpeningLines } from '../../lib/training';
import { useGame } from '../analysis/gameStore';
import { MoveTrail, Panel, SideBadge } from './parts';
import { TrainerBoard, TrainerLayout, uciShape } from './TrainerBoard';
import { replayLine } from './useLineDrill';

const lang = (l: string | undefined): Language => (l === 'ru' ? 'ru' : 'en');
const SIDES = ['white', 'black'] as const;

/** "Sicilian Defense: Najdorf Variation" under "Sicilian Defense" → "Najdorf Variation". */
const shortName = (name: string, deck: string) => (name.startsWith(`${deck}: `) || name.startsWith(`${deck}, `) ? name.slice(deck.length + 2) : name);

/**
 * Everything about one opening: a board to try its lines on, its main ideas, variations, traps
 * and puzzles, and the way into the drill.
 */
export function OpeningPage({
  data,
  deck,
  onOpen,
  onTrain,
  onBack,
}: {
  data: OpeningLines;
  deck: string;
  onOpen: (deck: string) => void;
  onTrain: (color: Side) => void;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const language = lang(i18n.resolvedLanguage);
  const navigate = useNavigate();
  const entry = data.catalog.find((d) => d.name === deck);
  const mainSide = useMemo(() => defaultDeckColor(data.lines, deck), [data, deck]);
  const start = useMemo(() => deckStart(data.lines, deck), [data, deck]);
  const variations = useMemo(() => deckVariations(data.catalog, deck), [data, deck]);
  const traps = useMemo(() => deckTraps(data.lines, deck), [data, deck]);
  const ideas = openingIdeas(deck, language);
  const drillSize = useMemo(() => ({ white: deckLines(data.lines, deck, 'white').length, black: deckLines(data.lines, deck, 'black').length }), [data, deck]);

  // The board: starts at the opening's position, any legal move can be tried.
  const [played, setPlayed] = useState<string[]>(start);
  const [orientation, setOrientation] = useState<Side>(mainSide);
  const line = useMemo(() => replayLine(played), [played]);
  const book = useMemo(() => bookMoves(data.lines, line.moves, deck), [data, line.moves, deck]);
  const here = useMemo(() => positionName(data.lines, line.moves), [data, line.moves]);
  const bookSans = useMemo(() => new Map(book.map((m) => [m.uci, replayLine([...line.moves, m.uci]).sans.at(-1) ?? m.uci])), [book, line.moves]);
  const onMove = (uci: string) => {
    const next = replayLine([...line.moves, uci]);
    if (next.moves.length > line.moves.length) setPlayed(next.moves);
  };

  // Your progress in this opening, for each side.
  const [decks, setDecks] = useState<TrainingDeck[] | null>(null);
  useEffect(() => {
    fetchDecks().then(
      (d) => setDecks(d.filter((x) => x.kind === 'opening' && x.deck === deck)),
      () => setDecks([]),
    );
  }, [deck]);

  // How many puzzles from this opening there are (Lichess tags are opening and variation only).
  const tags = deckPuzzleTags(deck);
  const [puzzles, setPuzzles] = useState<number | null>(null);
  useEffect(() => {
    setPuzzles(null);
    fetchPuzzleOpenings(tags.family).then(
      (list) => setPuzzles(list.find((o) => o.tag === tags.opening)?.count ?? 0),
      () => setPuzzles(0),
    );
  }, [tags.family, tags.opening]);
  const puzzleLink = `/training/puzzles?${new URLSearchParams(tags.opening === tags.family ? { family: tags.family } : tags).toString()}`;

  const openInAnalysis = () => {
    const sans = line.sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ');
    if (useGame.getState().loadPgn(sans || '*')) {
      if (useGame.getState().orientation !== orientation) useGame.getState().flip();
      void navigate('/');
    }
  };

  const shapes = book.slice(0, 4).map((m, i) => uciShape(m.uci, m.inDeck ? (i === 0 ? 'green' : 'blue') : 'paleGrey'));
  const smallButton = 'rounded bg-neutral-700 px-2 py-1 text-xs hover:bg-neutral-600 disabled:opacity-40';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="text-sm text-neutral-400 hover:text-white" onClick={onBack}>
          ← {t('training.opening.all')}
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {entry && <span className="mr-2 font-mono text-sm text-neutral-400">{entry.eco}</span>}
          {deck}
        </h2>
      </div>

      <TrainerLayout
        board={
          <>
            <TrainerBoard
              fen={line.fens.at(-1)!}
              orientation={orientation}
              lastMove={line.moves.at(-1) ?? null}
              interactive
              shapes={shapes}
              revision={line.moves.length}
              onMove={onMove}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallButton} disabled={!line.moves.length} onClick={() => setPlayed(line.moves.slice(0, -1))}>
                ‹ {t('training.opening.undo')}
              </button>
              <button type="button" className={smallButton} onClick={() => setPlayed(start)}>
                ⟲ {t('training.opening.toStart')}
              </button>
              <button type="button" className={smallButton} onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
                ⇅ {t('training.opening.flip')}
              </button>
              <button type="button" className={`${smallButton} ml-auto`} onClick={openInAnalysis}>
                🔍 {t('training.opening.openInAnalysis')}
              </button>
            </div>
          </>
        }
      >
        <Panel title={t('training.opening.train')}>
          <div className="grid gap-2">
            {SIDES.map((side) => {
              const progress = decks?.find((d) => d.color === side);
              return (
                <div key={side} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!drillSize[side]}
                    onClick={() => onTrain(side)}
                    className={`rounded px-3 py-1.5 text-sm font-semibold disabled:opacity-40 ${side === mainSide ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-neutral-700 hover:bg-neutral-600'}`}
                  >
                    {t('training.openings.playAs', { context: side })}
                  </button>
                  <span className="text-xs text-neutral-400">
                    {progress
                      ? t('training.opening.progress', { learned: progress.learned, total: drillSize[side], due: progress.due })
                      : t('training.openings.lines', { count: drillSize[side] })}
                  </span>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title={t('training.opening.explore')}>
          <p className="truncate text-sm">
            <span className="text-neutral-500">{t('training.opening.position')}: </span>
            {here ? here.name : t('training.opening.startPosition')}
          </p>
          <MoveTrail sans={line.sans} />
          {book.length ? (
            <>
              <p className="text-xs text-neutral-500">{t('training.opening.exploreHint')}</p>
              <ul className="flex max-h-64 flex-col overflow-y-auto">
                {book.map((m) => (
                  <li key={m.uci}>
                    <button
                      type="button"
                      onClick={() => onMove(m.uci)}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-neutral-700 ${m.inDeck ? '' : 'text-neutral-500'}`}
                    >
                      <span className="w-14 shrink-0 font-mono font-semibold">{bookSans.get(m.uci)}</span>
                      <span className="min-w-0 flex-1 truncate text-xs">{m.name}</span>
                      <span className="shrink-0 text-xs text-neutral-500">{m.lines}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-xs text-neutral-500">{t('training.opening.outOfBook')}</p>
          )}
        </Panel>
      </TrainerLayout>

      <div className="mx-auto grid w-full max-w-6xl items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Panel title={t('training.opening.ideas')}>
          {ideas ? (
            <>
              {ideas.from !== deck && <p className="text-xs text-neutral-500">{t('training.opening.ideasFrom', { name: ideas.from })}</p>}
              <ul className="flex list-disc flex-col gap-2 pl-4 text-sm text-neutral-200">
                {ideas.ideas.map((idea) => (
                  <li key={idea}>{idea}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-neutral-500">{t('training.opening.noIdeas')}</p>
          )}
        </Panel>

        <Panel title={t('training.opening.traps')}>
          {traps.length ? (
            <ul className="flex flex-col gap-1">
              {traps.map((trap) => (
                <li key={trap.id}>
                  <Link to={`/training/traps/${trap.id}`} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-neutral-700">
                    <span className="min-w-0 flex-1 truncate">{trap.name[language]}</span>
                    <span className="shrink-0 text-xs text-neutral-500">{t('training.traps.moves', { count: Math.ceil(trapMoves(trap).length / 2) })}</span>
                    <SideBadge side={trap.side} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-500">{t('training.opening.noTraps')}</p>
          )}
          <div className="border-t border-neutral-700/60 pt-2 text-sm">
            {puzzles === null ? (
              <span className="text-neutral-500">{t('training.loading')}</span>
            ) : puzzles > 0 ? (
              <Link to={puzzleLink} className="text-emerald-400 hover:underline">
                🧩 {t('training.opening.puzzles', { count: puzzles, name: puzzleTagName(tags.opening) })}
              </Link>
            ) : (
              <span className="text-neutral-500">{t('training.opening.noPuzzles')}</span>
            )}
          </div>
        </Panel>

        <Panel title={t('training.opening.variations')}>
          {variations.length ? (
            <ul className="flex max-h-96 flex-col overflow-y-auto">
              {variations.map((v) => (
                <li key={v.name}>
                  <button type="button" onClick={() => onOpen(v.name)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-neutral-700">
                    <span className="min-w-0 flex-1 truncate">{shortName(v.name, deck)}</span>
                    <span className="shrink-0 text-xs text-neutral-500">{t('training.openings.lines', { count: v.lines })}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-500">{t('training.opening.noVariations')}</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
