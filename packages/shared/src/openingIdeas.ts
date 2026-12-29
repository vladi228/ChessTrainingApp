// Main ideas of the most common openings, for the trainer's opening page. Written for this
// project; general, well-known plans only. Keys are names from the Lichess opening list.

import { Chess } from 'chess.js';
import type { Language } from './api';
import { type DeckEntry, inDeck, type OpeningLine, openingFamily } from './training';
import { TRAPS, type Trap, trapMoves } from './traps';

export const OPENING_IDEAS: Record<string, Record<Language, string[]>> = {
  'Italian Game': {
    en: [
      'The bishop on c4 aims at f7, the weakest square near Black’s king.',
      'White’s classical plan is c3 and d4 for a big pawn center. The quieter plan is d3 with a slow build-up (Giuoco Pianissimo).',
      'Black usually answers 3...Bc5 (Giuoco Piano) or 3...Nf6 (Two Knights), which allows the sharp 4.Ng5.',
    ],
    ru: [
      'Слон c4 нацелен на f7 — самое слабое поле рядом с чёрным королём.',
      'Классический план белых — c3 и d4 с сильным пешечным центром. Более спокойный — d3 и неторопливое развитие (Джуоко пьяниссимо).',
      'Обычные ответы чёрных — 3...Сc5 (Джуоко пиано) или 3...Кf6 (защита двух коней), после которой возможно острое 4.Кg5.',
    ],
  },
  'Ruy Lopez': {
    en: [
      'The bishop attacks the knight that defends e5, so the pressure on e5 grows over time.',
      '3...a6 (Morphy Defense) asks the bishop to decide; White usually keeps it with Ba4 and castles.',
      'A typical White plan: c3 and d4, with the knight going Nbd2–f1–g3. Black’s solid alternative is the Berlin (3...Nf6).',
    ],
    ru: [
      'Слон нападает на коня, защищающего e5, и давление на e5 со временем растёт.',
      '3...a6 (защита Морфи) ставит слону вопрос; белые обычно сохраняют его ходом Сa4 и рокируют.',
      'Типичный план белых — c3 и d4 и маршрут коня Кbd2–f1–g3. Надёжная альтернатива чёрных — берлинская защита (3...Кf6).',
    ],
  },
  'Scotch Game': {
    en: [
      'White opens the center at once: after 3...exd4 4.Nxd4 the knight stands in the middle and White has more space.',
      'Black hits back with 4...Bc5 or 4...Nf6, attacking the d4 knight or the e4 pawn.',
    ],
    ru: [
      'Белые сразу вскрывают центр: после 3...exd4 4.Кxd4 конь стоит в центре, у белых больше пространства.',
      'Чёрные отвечают 4...Сc5 или 4...Кf6, нападая на коня d4 или пешку e4.',
    ],
  },
  'Vienna Game': {
    en: [
      'White develops the knight before moving the f-pawn, keeping f4 (the Vienna Gambit) ready to attack e5.',
      'The main answer is 2...Nf6; Black often strikes in the center with ...d5.',
    ],
    ru: [
      'Белые выводят коня раньше пешки f, сохраняя ход f4 (венский гамбит) для атаки на e5.',
      'Основной ответ — 2...Кf6; часто чёрные наносят удар в центре ходом ...d5.',
    ],
  },
  "King's Gambit": {
    en: [
      'White gives the f-pawn to open the f-file and build a big center with d4.',
      'Accepting with 2...exf4 leads to sharp play where White’s king is exposed too. Declining with 2...Bc5, or the counterattack 2...d5, are good alternatives.',
    ],
    ru: [
      'Белые отдают пешку f, чтобы открыть линию f и построить центр ходом d4.',
      'Принятие 2...exf4 ведёт к острой игре, где белый король тоже открыт. Хорошие альтернативы — отказ 2...Сc5 или контрудар 2...d5.',
    ],
  },
  'Sicilian Defense': {
    en: [
      'Black fights for d4 with a side pawn, so the position is unbalanced from move one.',
      'In the Open Sicilian (2.Nf3 and 3.d4) White trades the d-pawn for the c-pawn and gets faster development, often attacking on the kingside; Black gets the half-open c-file and counterplay on the queenside.',
      'Main systems: Najdorf (5...a6), Dragon (...g6), Sveshnikov (...e5), Scheveningen and Taimanov (...e6). White’s side roads: the Alapin (2.c3), the Rossolimo (3.Bb5), the Grand Prix (f4).',
    ],
    ru: [
      'Чёрные борются за d4 фланговой пешкой, и позиция несимметрична с первого хода.',
      'В открытом варианте (2.Кf3 и 3.d4) белые меняют пешку d на пешку c, быстрее развиваются и часто атакуют на королевском фланге; у чёрных полуоткрытая линия c и контригра на ферзевом.',
      'Главные системы: Найдорф (5...a6), дракон (...g6), Свешников (...e5), Шевенинген и Тайманов (...e6). Боковые пути белых: Алапин (2.c3), Россолимо (3.Сb5), Гран-при (f4).',
    ],
  },
  'French Defense': {
    en: [
      'Black builds a solid pawn chain (e6, d5) and challenges e4 at once.',
      'The c8 bishop is often shut in by its own pawns: freeing it or trading it is a lasting concern.',
      'When White plays e5 (the Advance), Black attacks the base of the chain with ...c5 and later ...f6.',
    ],
    ru: [
      'Чёрные строят прочную пешечную цепь (e6, d5) и сразу оспаривают e4.',
      'Слон c8 часто заперт своими пешками: освободить или разменять его — постоянная задача.',
      'Если белые играют e5 (система продвижения), чёрные атакуют основание цепи ходами ...c5 и позже ...f6.',
    ],
  },
  'Caro-Kann Defense': {
    en: [
      'Like the French, Black challenges e4 with ...d5, but keeps the c8 bishop free: it often goes to f5 or g4 before ...e6.',
      'A solid structure with few weaknesses. White’s main tries: the Advance (3.e5), the Classical (3.Nc3 dxe4 4.Nxe4), the Exchange and the Panov Attack.',
    ],
    ru: [
      'Как и во французской, чёрные оспаривают e4 ходом ...d5, но оставляют слона c8 свободным: он часто выходит на f5 или g4 до ...e6.',
      'Прочная структура без слабостей. Главные попытки белых: система продвижения (3.e5), классика (3.Кc3 dxe4 4.Кxe4), разменный вариант и атака Панова.',
    ],
  },
  'Scandinavian Defense': {
    en: [
      'Black hits e4 at once. After 2.exd5 Qxd5 3.Nc3 the queen has to move again (to a5 or d6): Black loses a tempo but develops easily.',
      'The other try, 2...Nf6, wins the pawn back a little later.',
    ],
    ru: [
      'Чёрные сразу бьют по e4. После 2.exd5 Фxd5 3.Кc3 ферзю приходится уйти (на a5 или d6): чёрные теряют темп, но легко развиваются.',
      'Другой путь, 2...Кf6, отыгрывает пешку чуть позже.',
    ],
  },
  'Pirc Defense': {
    en: [
      'Black lets White build a big center, puts the bishop on g7 and attacks the center later with ...c5 or ...e5.',
      'White’s most aggressive answer is the Austrian Attack with f4.',
    ],
    ru: [
      'Чёрные позволяют белым построить большой центр, ставят слона на g7 и позже атакуют центр ходами ...c5 или ...e5.',
      'Самый агрессивный ответ белых — австрийская атака с f4.',
    ],
  },
  "Queen's Gambit Declined": {
    en: [
      'Black keeps a pawn on d5 and stays solid; the c8 bishop is the problem piece.',
      'Black’s typical freeing moves are ...c5 or ...e5. In the Exchange Variation White often plays the minority attack: b4 and b5 against Black’s queenside pawns.',
    ],
    ru: [
      'Чёрные держат пешку на d5 и играют надёжно; проблемная фигура — слон c8.',
      'Типичные освобождающие ходы чёрных — ...c5 или ...e5. В разменном варианте белые часто проводят атаку меньшинства: b4 и b5 против пешек ферзевого фланга.',
    ],
  },
  "Queen's Gambit Accepted": {
    en: [
      'Black takes on c4 not to keep the pawn but to get free play; White wins it back with e3 and Bxc4.',
      'Holding the pawn with ...b5 is risky (see the trap). Black then hits the center with ...c5 and ...e6.',
    ],
    ru: [
      'Чёрные берут на c4 не ради пешки, а ради свободной игры; белые отыгрывают её ходами e3 и Сxc4.',
      'Держать пешку ходом ...b5 опасно (см. ловушку). Затем чёрные бьют по центру ходами ...c5 и ...e6.',
    ],
  },
  'Slav Defense': {
    en: [
      'Black defends d5 with the c-pawn, keeping the c8 bishop free (it often goes to f5).',
      'When Black takes on c4, ...b5 to keep the pawn is a recurring idea; White often stops it with a4.',
    ],
    ru: [
      'Чёрные защищают d5 пешкой c и оставляют слона c8 свободным (он часто выходит на f5).',
      'Когда чёрные берут на c4, идея ...b5 для удержания пешки встречается постоянно; белые часто мешают ей ходом a4.',
    ],
  },
  "King's Indian Defense": {
    en: [
      'Black gives White the center at first and strikes back later with ...e5 or ...c5.',
      'A typical picture: White closes the center with d5 and attacks on the queenside (c5), while Black storms the kingside with ...f5, ...f4 and ...g5.',
    ],
    ru: [
      'Сначала чёрные отдают белым центр, а позже наносят удар ходами ...e5 или ...c5.',
      'Типичная картина: белые закрывают центр ходом d5 и атакуют на ферзевом фланге (c5), а чёрные идут штурмом на королевском: ...f5, ...f4 и ...g5.',
    ],
  },
  'Nimzo-Indian Defense': {
    en: [
      '3...Bb4 pins the c3 knight to stop e4.',
      'Black is often ready to take on c3, giving White doubled c-pawns and the bishop pair; the fight is about whether those pawns become weak.',
    ],
    ru: [
      '3...Сb4 связывает коня c3, чтобы помешать e4.',
      'Чёрные часто готовы взять на c3: у белых сдвоенные пешки c и два слона, и вся борьба — станут ли эти пешки слабыми.',
    ],
  },
  'Grünfeld Defense': {
    en: [
      'Black lets White take on d5 and build a big center (after cxd5 Nxd5 and e4), then attacks it with the g7 bishop, ...c5 and the pieces.',
    ],
    ru: [
      'Чёрные позволяют белым взять на d5 и построить большой центр (после cxd5 Кxd5 и e4), а затем атакуют его слоном g7, ходом ...c5 и фигурами.',
    ],
  },
  'Dutch Defense': {
    en: [
      'Black controls e4 with the f-pawn and plays for the kingside. Main setups: Leningrad (...g6), Stonewall (...d5, ...e6, ...c6) and Classical.',
      'The cost: the e8–h5 diagonal near Black’s king is weakened.',
    ],
    ru: [
      'Чёрные контролируют e4 пешкой f и играют на королевском фланге. Главные схемы: ленинградская (...g6), каменная стена (...d5, ...e6, ...c6) и классическая.',
      'Цена — ослабленная диагональ e8–h5 рядом с чёрным королём.',
    ],
  },
  'English Opening': {
    en: [
      'White controls d5 from the side, often with a fianchetto (g3, Bg2) and Nc3.',
      'It can turn into a d4 opening; against 1...e5 it is like a Sicilian with colors reversed and an extra move for White.',
    ],
    ru: [
      'Белые контролируют d5 с фланга, часто с фианкетто (g3, Сg2) и Кc3.',
      'Может перейти в дебют ферзевой пешки; против 1...e5 это сицилианская с переменой цвета и лишним темпом у белых.',
    ],
  },
  'London System': {
    en: [
      'White sets up the same way against almost anything: d4, Bf4, e3, Nf3, c3, Bd3, Nbd2 — a solid pyramid.',
      'Plans: Ne5 and a kingside attack, or slow play. Black often answers with ...c5 and ...Qb6, hitting b2.',
    ],
    ru: [
      'Белые строят одну и ту же схему почти против всего: d4, Сf4, e3, Кf3, c3, Сd3, Кbd2 — прочная пирамида.',
      'Планы: Кe5 и атака на короля или спокойная игра. Чёрные часто отвечают ...c5 и ...Фb6 с нападением на b2.',
    ],
  },
  "Petrov's Defense": {
    en: [
      'Black counterattacks e4 instead of defending e5: symmetrical, solid and often equal.',
      'After 3.Nxe5, copying with 3...Nxe4 is a mistake (see the trap): first 3...d6, then ...Nxe4.',
    ],
    ru: [
      'Чёрные контратакуют e4 вместо защиты e5: симметрично, надёжно, часто равно.',
      'После 3.Кxe5 повторять ход 3...Кxe4 — ошибка (см. ловушку): сначала 3...d6, потом ...Кxe4.',
    ],
  },
};

/**
 * Ideas for a deck: its own, else its opening's (a variation shows the opening's ideas), else those
 * of the opening it is named after ("King's Gambit Accepted" → "King's Gambit").
 */
export function openingIdeas(deck: string, lang: Language): { from: string; ideas: string[] } | null {
  const family = openingFamily(deck);
  const parent = Object.keys(OPENING_IDEAS)
    .filter((k) => family.startsWith(`${k} `))
    .sort((a, b) => b.length - a.length)[0];
  for (const name of [deck, family, parent]) {
    const ideas = name ? OPENING_IDEAS[name]?.[lang] : undefined;
    if (ideas) return { from: name!, ideas };
  }
  return null;
}

const startsWith = (line: readonly string[], prefix: readonly string[]) => prefix.length <= line.length && prefix.every((m, i) => line[i] === m);

/** Where a deck starts: its own named position, else the moves all its lines share. */
export function deckStart(all: readonly OpeningLine[], deck: string): string[] {
  const exact = all.filter((l) => l.name === deck).sort((a, b) => a.moves.length - b.moves.length)[0];
  if (exact) return [...exact.moves];
  const lines = all.filter((l) => inDeck(l.name, deck));
  if (!lines.length) return [];
  const common = [...lines[0]!.moves];
  for (const l of lines) {
    let i = 0;
    while (i < common.length && l.moves[i] === common[i]) i++;
    common.length = i;
  }
  return common;
}

/** The variations one level below a deck: "Sicilian Defense" → "Sicilian Defense: Najdorf Variation", ... */
export function deckVariations(catalog: readonly DeckEntry[], deck: string): DeckEntry[] {
  const depth = (name: string) => (name.includes(':') ? 1 + (name.split(':')[1]!.match(/,/g)?.length ?? 0) : 0);
  const below = depth(deck) + 1;
  return catalog
    .filter((e) => e.name !== deck && depth(e.name) === below && openingFamily(e.name) === openingFamily(deck) && inDeck(e.name, deck))
    .concat(deck.includes(':') ? [] : catalog.filter((e) => !e.name.includes(':') && e.name.startsWith(`${deck} `)))
    .sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name));
}

/** A trap's moves in UCI. */
export function trapUci(trap: Trap): string[] {
  const chess = new Chess();
  return trapMoves(trap).map((san) => {
    const m = chess.move(san);
    return m.from + m.to + (m.promotion ?? '');
  });
}

let trapUciCache: Map<string, string[]> | null = null;

/** Traps whose line passes through a named position of the deck. */
export function deckTraps(all: readonly OpeningLine[], deck: string): Trap[] {
  trapUciCache ??= new Map(TRAPS.map((t) => [t.id, trapUci(t)]));
  const named = all.filter((l) => inDeck(l.name, deck) && l.moves.length > 0);
  return TRAPS.filter((t) => {
    const moves = trapUciCache!.get(t.id)!;
    return named.some((l) => startsWith(moves, l.moves));
  });
}

/** Lichess puzzle tags for a deck: its opening and, for a variation, the variation (Lichess tags go no deeper). */
export function deckPuzzleTags(deck: string): { family: string; opening: string } {
  const variation = deck.split(',')[0]!.trim();
  return { family: puzzleTagOf(openingFamily(deck)), opening: puzzleTagOf(variation) };
}

/** The position's own name, or the last name on the way to it. */
export function positionName(all: readonly OpeningLine[], played: readonly string[]): OpeningLine | null {
  let best: OpeningLine | null = null;
  for (const l of all) {
    if (startsWith(played, l.moves) && (!best || l.moves.length > best.moves.length)) best = l;
  }
  return best;
}

export interface BookMove {
  uci: string;
  /** Named lines through the move. */
  lines: number;
  /** The nearest named position the move leads to. */
  name: string;
  /** Whether any of those lines is in the deck. */
  inDeck: boolean;
}

/** Book moves from the position after `played`, the deck's first, then the most common. */
export function bookMoves(all: readonly OpeningLine[], played: readonly string[], deck: string): BookMove[] {
  const byMove = new Map<string, BookMove & { depth: number }>();
  for (const l of all) {
    if (l.moves.length <= played.length || !startsWith(l.moves, played)) continue;
    const uci = l.moves[played.length]!;
    const own = inDeck(l.name, deck);
    const m = byMove.get(uci);
    if (!m) byMove.set(uci, { uci, lines: 1, name: l.name, inDeck: own, depth: l.moves.length });
    else {
      m.lines++;
      m.inDeck ||= own;
      if (l.moves.length < m.depth || (l.moves.length === m.depth && own && !inDeck(m.name, deck))) {
        m.name = l.name;
        m.depth = l.moves.length;
      }
    }
  }
  return [...byMove.values()]
    .sort((a, b) => Number(b.inDeck) - Number(a.inDeck) || b.lines - a.lines)
    .map(({ depth: _, ...m }) => m);
}

/**
 * The Lichess puzzle tag of an opening name, e.g. "King's Gambit Accepted" → "Kings_Gambit_Accepted",
 * "Grünfeld Defense: Exchange Variation" → "Grunfeld_Defense_Exchange_Variation".
 */
export function puzzleTagOf(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/'/g, '')
    .replace(/[^A-Za-z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
