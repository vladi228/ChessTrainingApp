// Classic opening traps for the trainer. Lines and texts are written for this project
// (the moves themselves are well-known chess facts). Every line is checked by traps.test.ts
// (legal moves) and was checked with Stockfish: the final position is winning for `side`.

import type { Language } from './api';

export interface Trap {
  id: string;
  name: Record<Language, string>;
  /** The side that sets the trap: the trainee plays this side. */
  side: 'white' | 'black';
  /** The line from the start position, SAN, space-separated. */
  moves: string;
  /** 0-based ply index of the victim's losing move. */
  mistake: number;
  /** What happens, shown when the trap is complete. */
  idea: Record<Language, string>;
}

export const TRAPS: readonly Trap[] = [
  {
    id: 'scholars-mate',
    name: { en: "Scholar's Mate", ru: 'Детский мат' },
    side: 'white',
    moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#',
    mistake: 5,
    idea: {
      en: 'Queen and bishop both aim at f7, which only the king defends. 3...Nf6 attacks the queen but forgets f7; 3...g6 or 3...Qe7 would hold.',
      ru: 'Ферзь и слон бьют по f7, который защищает только король. 3...Кf6 нападает на ферзя, но забывает про f7; держали 3...g6 или 3...Фe7.',
    },
  },
  {
    id: 'fools-mate',
    name: { en: "Fool's Mate", ru: 'Дурацкий мат' },
    side: 'black',
    moves: 'f3 e5 g4 Qh4#',
    mistake: 2,
    idea: {
      en: 'The fastest mate in chess: f3 and g4 open the e1–h4 diagonal, and the queen mates at once.',
      ru: 'Самый быстрый мат: ходы f3 и g4 открывают диагональ e1–h4, и ферзь сразу ставит мат.',
    },
  },
  {
    id: 'legals-mate',
    name: { en: "Légal's Mate", ru: 'Мат Легаля' },
    side: 'white',
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#',
    mistake: 9,
    idea: {
      en: 'White gives the queen: after 5...Bxd1 the knights and the bishop mate the king. 5...dxe5 6.Qxg4 only costs Black a pawn.',
      ru: 'Белые отдают ферзя: после 5...Сxd1 кони и слон матуют короля. После 5...dxe5 6.Фxg4 чёрные теряют лишь пешку.',
    },
  },
  {
    id: 'blackburne-shilling',
    name: { en: 'Blackburne Shilling Gambit trap', ru: 'Ловушка в гамбите Блэкберна–Шиллинга' },
    side: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
    mistake: 8,
    idea: {
      en: '4.Nxe5 grabs a pawn, and 4...Qg5 hits g2 and the knight. Taking f7 as well with 5.Nxf7?? lets the queen eat g2 and e4, and ...Nf3 mates.',
      ru: '4.Кxe5 берёт пешку, а 4...Фg5 бьёт по g2 и коню. Если ещё взять 5.Кxf7??, ферзь съедает g2 и e4, и ...Кf3 ставит мат.',
    },
  },
  {
    id: 'elephant-trap',
    name: { en: 'Elephant Trap', ru: 'Слоновая ловушка' },
    side: 'black',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8',
    mistake: 10,
    idea: {
      en: 'The f6 knight looks pinned, but it is not: 6...Nxd5! gives the queen, and 7...Bb4+ wins it back with a piece extra.',
      ru: 'Конь f6 кажется связанным, но это не так: 6...Кxd5! отдаёт ферзя, а 7...Сb4+ отыгрывает его с лишней фигурой.',
    },
  },
  {
    id: 'lasker-trap',
    name: { en: 'Lasker Trap', ru: 'Ловушка Ласкера' },
    side: 'black',
    moves: 'd4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+ Rxg1 Bg4+ Ke1 Qxd1+',
    mistake: 10,
    idea: {
      en: 'In the Albin Countergambit, 6.Bxb4?? (6.fxe3 was needed) lets the pawn take f2 with check and become a knight on g1, again with check; then Bg4+ wins the queen.',
      ru: 'В контргамбите Альбина 6.Сxb4?? (нужно было 6.fxe3) позволяет пешке взять f2 с шахом и превратиться в коня на g1, снова с шахом; затем Сg4+ выигрывает ферзя.',
    },
  },
  {
    id: 'noahs-ark',
    name: { en: "Noah's Ark Trap", ru: 'Ловушка «Ноев ковчег»' },
    side: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4',
    mistake: 14,
    idea: {
      en: 'After 8.Qxd4? the pawns chase the queen with tempo, and ...c4 shuts the b3 bishop in with no way out.',
      ru: 'После 8.Фxd4? пешки гонят ферзя с темпом, а ...c4 запирает слона b3 без выхода.',
    },
  },
  {
    id: 'englund-trap',
    name: { en: 'Englund Gambit Trap', ru: 'Ловушка в гамбите Энглунда' },
    side: 'black',
    moves: 'd4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 Qd2 Bxc3 Qxc3 Qc1#',
    mistake: 10,
    idea: {
      en: '6.Bc3? attacks the queen but walks into ...Bb4: after the exchanges the queen mates on c1.',
      ru: '6.Сc3? нападает на ферзя, но попадает под ...Сb4: после разменов ферзь ставит мат на c1.',
    },
  },
  {
    id: 'siberian-trap',
    name: { en: 'Siberian Trap', ru: 'Сибирская ловушка' },
    side: 'black',
    moves: 'e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4 h3 Nd4',
    mistake: 16,
    idea: {
      en: 'In the Smith–Morra Gambit, 9.h3? lets ...Nd4 hit the queen; if 10.Nxd4, then ...Qh2# because the f3 knight has left.',
      ru: 'В гамбите Смита–Морры 9.h3? позволяет ...Кd4 с нападением на ферзя; на 10.Кxd4 следует ...Фh2#, ведь конь ушёл с f3.',
    },
  },
  {
    id: 'mortimer-trap',
    name: { en: 'Mortimer Trap', ru: 'Ловушка Мортимера' },
    side: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4 Qa5+ c3 Qxe5',
    mistake: 8,
    idea: {
      en: '4...Ne7 offers the e5 pawn. After 5.Nxe5? c6 the bishop has to move, and ...Qa5+ picks up the knight on e5.',
      ru: '4...Кe7 отдаёт пешку e5. После 5.Кxe5? c6 слону приходится уйти, и ...Фa5+ забирает коня e5.',
    },
  },
  {
    id: 'kieninger-trap',
    name: { en: 'Kieninger Trap', ru: 'Ловушка Кининджера' },
    side: 'black',
    moves: 'd4 Nf6 c4 e5 dxe5 Ng4 Nf3 Nc6 Bf4 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4 Nd3#',
    mistake: 14,
    idea: {
      en: 'In the Budapest Gambit the queen on e7 stares at the white king. Taking the bishop allows ...Nd3#: a smothered mate.',
      ru: 'В будапештском гамбите ферзь e7 смотрит на белого короля. Взятие слона позволяет ...Кd3#: спёртый мат.',
    },
  },
  {
    id: 'stafford-trap',
    name: { en: 'Stafford Gambit Trap', ru: 'Ловушка в гамбите Стаффорда' },
    side: 'black',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4 Bxd8 Bxf2+ Ke2 Bg4#',
    mistake: 10,
    idea: {
      en: '6.Bg5? pins the knight, but it moves anyway: ...Nxe4 gives the queen and mates with the two bishops.',
      ru: '6.Сg5? связывает коня, но он всё равно уходит: ...Кxe4 отдаёт ферзя и матует двумя слонами.',
    },
  },
  {
    id: 'froms-trap',
    name: { en: "From's Gambit Trap", ru: 'Ловушка в гамбите Фрома' },
    side: 'black',
    moves: 'f4 e5 fxe5 d6 exd6 Bxd6 Nc3 Qh4+ g3 Qxg3+ hxg3 Bxg3#',
    mistake: 6,
    idea: {
      en: 'Against the Bird Opening, 4.Nc3? lets the queen and bishop break in on the weak dark squares around the king.',
      ru: 'Против дебюта Берда 4.Кc3? позволяет ферзю и слону ворваться по ослабленным чёрным полям вокруг короля.',
    },
  },
  {
    id: 'damiano-trap',
    name: { en: "Damiano Defense punished", ru: 'Наказание защиты Дамиано' },
    side: 'white',
    moves: 'e4 e5 Nf3 f6 Nxe5 fxe5 Qh5+ g6 Qxe5+ Qe7 Qxh8',
    mistake: 5,
    idea: {
      en: '2...f6 weakens the king. After 3.Nxe5! fxe5? the queen checks, wins the e5 pawn with check and takes the rook.',
      ru: '2...f6 ослабляет короля. После 3.Кxe5! fxe5? ферзь шахует, берёт пешку e5 с шахом и забирает ладью.',
    },
  },
  {
    id: 'petrov-trap',
    name: { en: 'Petrov Defense Trap', ru: 'Ловушка в Русской партии' },
    side: 'white',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+ Be7 Nxd8',
    mistake: 7,
    idea: {
      en: 'Copying White with 3...Nxe4? is risky. After 4.Qe2 the knight must stay; 4...Nf6?? allows a discovered check that wins the queen.',
      ru: 'Повторять ходы белых 3...Кxe4? опасно. После 4.Фe2 коню надо стоять; 4...Кf6?? позволяет вскрытый шах с выигрышем ферзя.',
    },
  },
  {
    id: 'caro-kann-smothered',
    name: { en: 'Caro-Kann smothered mate', ru: 'Спёртый мат в защите Каро–Канн' },
    side: 'white',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#',
    mistake: 9,
    idea: {
      en: 'With the queen on e2 and the e-pawn still on e7, 5...Ngf6?? lets the knight mate on d6: the king is boxed in by its own pieces.',
      ru: 'Когда ферзь на e2, а пешка ещё на e7, 5...Кgf6?? позволяет мат конём на d6: короля запирают свои же фигуры.',
    },
  },
  {
    id: 'qga-trap',
    name: { en: "Queen's Gambit Accepted trap", ru: 'Ловушка в принятом ферзевом гамбите' },
    side: 'white',
    moves: 'd4 d5 c4 dxc4 e3 b5 a4 c6 axb5 cxb5 Qf3',
    mistake: 9,
    idea: {
      en: 'Holding the c4 pawn with ...b5 is risky: after 5...cxb5? the long diagonal is open, Qf3 hits the a8 rook, and Black loses a piece to save it.',
      ru: 'Защищать пешку c4 ходом ...b5 опасно: после 5...cxb5? большая диагональ открыта, Фf3 нападает на ладью a8, и чёрные теряют фигуру.',
    },
  },
  {
    id: 'hanham-trap',
    name: { en: 'Philidor Defense Trap', ru: 'Ловушка в защите Филидора' },
    side: 'white',
    moves: 'e4 e5 Nf3 d6 d4 Nd7 Bc4 Ngf6 Ng5 Be7 Bxf7+ Kf8 Ne6+',
    mistake: 9,
    idea: {
      en: 'In the Philidor, 5.Ng5 aims at f7. 5...Be7?? allows Bxf7+: the king must go to f8, and Ne6+ forks the king and the queen.',
      ru: 'В защите Филидора 5.Кg5 нацелен на f7. 5...Сe7?? позволяет Сxf7+: король уходит на f8, и Кe6+ берёт в вилку короля и ферзя.',
    },
  },
  {
    id: 'tarrasch-trap',
    name: { en: 'Tarrasch Trap', ru: 'Ловушка Тарраша' },
    side: 'white',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5 Be6 c3 Be7 Re1 O-O Nd4 Qd7 Nxe6 fxe6 Rxe4 dxe4 Qxd7',
    mistake: 21,
    idea: {
      en: 'In the Open Ruy Lopez, 11...Qd7? puts the queen on the d-file: after Nxe6 and Rxe4!, taking the rook opens the file and the queen is lost.',
      ru: 'В открытом варианте испанской 11...Фd7? ставит ферзя на линию d: после Кxe6 и Лxe4! взятие ладьи открывает линию, и ферзь гибнет.',
    },
  },
  {
    id: 'dutch-trap',
    name: { en: 'Dutch Defense mate', ru: 'Мат в голландской защите' },
    side: 'white',
    moves: 'd4 f5 Bg5 h6 Bh4 g5 Bg3 f4 e3 h5 Bd3 Rh6 Qxh5+ Rxh5 Bg6#',
    mistake: 11,
    idea: {
      en: 'Black chases the bishop with pawns, but the king is now wide open: 6...Rh6? lets the queen sacrifice on h5 and Bg6 mates.',
      ru: 'Чёрные гонят слона пешками, но король остаётся открытым: 6...Лh6? позволяет жертву ферзя на h5 и мат Сg6.',
    },
  },
  {
    id: 'fishing-pole',
    name: { en: 'Fishing Pole Trap', ru: 'Ловушка «Удочка»' },
    side: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Ne1 Qh4 f3 g3',
    mistake: 10,
    idea: {
      en: 'Taking the knight with 6.hxg4? opens the h-file for the rook. The queen joins on h4, and mate on h2 cannot be stopped.',
      ru: 'Взятие коня 6.hxg4? открывает линию h для ладьи. Ферзь приходит на h4, и мат на h2 не остановить.',
    },
  },
];

export const trapMoves = (trap: Trap): string[] => trap.moves.split(' ');
