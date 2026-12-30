import { type MissedWin, type MoveStats, type Phase, PHASES, type Side, type Stats, STATS_PERIODS, type TimeClass, type WDL } from '@chess/shared';
import { type SQL, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../app';

const Query = z.object({
  timeClass: z.enum(['bullet', 'blitz', 'rapid', 'daily']).optional(),
  period: z.enum(STATS_PERIODS).default('1y'),
});

const PERIOD_INTERVAL = { '3m': '3 months', '1y': '1 year', all: null } as const;
/** Blunders, mistakes (a missed win counts as one) and inaccuracies among the user's own moves. */
const MOVE_COUNTS = sql`
  count(*)::int as moves,
  avg(m.accuracy)::float as accuracy,
  count(*) filter (where m.classification = 'inaccuracy')::int as inaccuracies,
  count(*) filter (where m.classification in ('mistake', 'miss'))::int as mistakes,
  count(*) filter (where m.classification = 'blunder')::int as blunders`;
/** The user's own moves outside the book, in reviewed games. */
const MY_MOVES = sql`join analysis_moves m on m.game_id = g.id and m.color = g.my_color and not m.is_book`;
const MY_ACCURACY = sql`case when g.my_color = 'white' then a.accuracy_white else a.accuracy_black end`;
const MY_RATING = sql`case when g.my_color = 'white' then g.white_rating else g.black_rating end`;
/** Evaluation after a move from the user's side, in centipawns (a forced mate is ±10000). */
const MY_EVAL = sql`case
  when m.eval_after->>'type' = 'mate' then case when ((m.eval_after->>'value')::int > 0) = (g.my_color = 'white') then 10000 else -10000 end
  else (m.eval_after->>'value')::int * case when g.my_color = 'white' then 1 else -1 end end`;
/** Clearly winning: +3 or better. */
const WINNING_CP = 300;

type Counts = { moves: number; accuracy: number | null; inaccuracies: number; mistakes: number; blunders: number };
const moveStats = (r?: Counts): MoveStats => ({
  moves: r?.moves ?? 0,
  accuracy: r?.accuracy ?? null,
  inaccuracies: r?.inaccuracies ?? 0,
  mistakes: r?.mistakes ?? 0,
  blunders: r?.blunders ?? 0,
});
const wdl = (): WDL => ({ win: 0, draw: 0, loss: 0 });

/** Stats over the user's rated games (GET /api/stats?timeClass&period). */
export const statsRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  app.addHook('preHandler', async (req) => {
    requireUser(req);
  });

  app.get('/', async (req): Promise<Stats> => {
    const q = Query.parse(req.query);
    const interval = PERIOD_INTERVAL[q.period];
    const where: SQL = sql`g.user_id = ${req.user!.id} and g.rated
      ${q.timeClass ? sql`and g.time_class = ${q.timeClass}` : sql``}
      ${interval ? sql`and g.played_at >= now() - ${interval}::interval` : sql``}`;
    const rows = async <T extends Record<string, unknown>>(query: SQL) => (await db.execute<T>(query)).rows;

    const [groups, moveGroups, history, ratings, phases, pressure, endings, advantage, openings] = await Promise.all([
      rows<{ color: Side; result: keyof WDL; time_class: TimeClass; n: number; reviewed: number; acc_sum: number | null }>(sql`
        select g.my_color as color, g.result, g.time_class, count(*)::int as n, count(a.game_id)::int as reviewed, sum(${MY_ACCURACY})::float as acc_sum
        from games g left join game_analyses a on a.game_id = g.id
        where ${where} group by 1, 2, 3`),
      rows<Counts & { time_class: TimeClass; games: number }>(sql`
        select g.time_class, count(distinct g.id)::int as games, ${MOVE_COUNTS}
        from games g ${MY_MOVES} where ${where} group by 1`),
      rows<{ start: string; games: number; accuracy: number }>(sql`
        select to_char(date_trunc(${q.period === '3m' ? 'week' : 'month'}, g.played_at), 'YYYY-MM-DD') as start,
               count(*)::int as games, avg(${MY_ACCURACY})::float as accuracy
        from games g join game_analyses a on a.game_id = g.id
        where ${where} group by 1 order by 1`),
      // The rating after the day's (or, over all time, the week's) last game.
      rows<{ time_class: TimeClass; date: string; rating: number }>(sql`
        select distinct on (t.time_class, t.date) t.time_class, t.date, t.rating from (
          select g.time_class, to_char(date_trunc(${q.period === 'all' ? 'week' : 'day'}, g.played_at), 'YYYY-MM-DD') as date, ${MY_RATING} as rating, g.played_at
          from games g where ${where} and ${MY_RATING} is not null
        ) t order by t.time_class, t.date, t.played_at desc`),
      rows<Counts & { phase: Phase }>(sql`
        select m.phase, ${MOVE_COUNTS} from games g ${MY_MOVES} where ${where} and m.phase is not null group by 1`),
      rows<Counts & { pressure: boolean }>(sql`
        select m.clock_ms < least(30000, split_part(g.time_control, '+', 1)::int * 150) as pressure, ${MOVE_COUNTS}
        from games g ${MY_MOVES}
        where ${where} and g.time_class <> 'daily' and m.clock_ms is not null and g.time_control ~ '^[0-9]+([+][0-9]+)?$'
        group by 1`),
      rows<{ result: keyof WDL; reason: string; count: number }>(sql`
        select g.result, coalesce(g.result_reason, 'unknown') as reason, count(*)::int as count
        from games g where ${where} group by 1, 2 order by 3 desc`),
      rows<{ id: string; played_at: Date; result: keyof WDL; opponent: string; opponent_rating: number | null; best: number }>(sql`
        select g.id, g.played_at, g.result, max(${MY_EVAL})::int as best,
               case when g.my_color = 'white' then g.black_name else g.white_name end as opponent,
               case when g.my_color = 'white' then g.black_rating else g.white_rating end as opponent_rating
        from games g join analysis_moves m on m.game_id = g.id
        where ${where} group by g.id having max(${MY_EVAL}) >= ${WINNING_CP}
        order by g.played_at desc`),
      rows<{ name: string; color: Side; result: keyof WDL; n: number; reviewed: number; acc_sum: number | null }>(sql`
        select split_part(g.opening, ':', 1) as name, g.my_color as color, g.result, count(*)::int as n,
               count(a.game_id)::int as reviewed, sum(${MY_ACCURACY})::float as acc_sum
        from games g left join game_analyses a on a.game_id = g.id
        where ${where} and g.opening is not null group by 1, 2, 3`),
    ]);

    // Results and accuracy per side and time class.
    const results: Record<Side, WDL> = { white: wdl(), black: wdl() };
    const byClass = new Map<TimeClass, { games: number; reviewed: number; results: WDL; accSum: number }>();
    let total = 0;
    let reviewed = 0;
    let accSum = 0;
    for (const g of groups) {
      results[g.color][g.result] += g.n;
      const c = byClass.get(g.time_class) ?? { games: 0, reviewed: 0, results: wdl(), accSum: 0 };
      c.games += g.n;
      c.reviewed += g.reviewed;
      c.results[g.result] += g.n;
      c.accSum += g.acc_sum ?? 0;
      byClass.set(g.time_class, c);
      total += g.n;
      reviewed += g.reviewed;
      accSum += g.acc_sum ?? 0;
    }
    const blundersByClass = new Map(moveGroups.map((m) => [m.time_class, m]));
    const reviewedGames = moveGroups.reduce((n, m) => n + m.games, 0);
    const sum = (k: 'inaccuracies' | 'mistakes' | 'blunders') => moveGroups.reduce((n, m) => n + m[k], 0);

    // Openings: per family and side.
    const byOpening = new Map<string, Stats['openings'][number] & { accSum: number }>();
    for (const o of openings) {
      const key = `${o.name}|${o.color}`;
      const e = byOpening.get(key) ?? { name: o.name, color: o.color, games: 0, results: wdl(), reviewed: 0, accuracy: null, accSum: 0 };
      e.games += o.n;
      e.results[o.result] += o.n;
      e.reviewed += o.reviewed;
      e.accSum += o.acc_sum ?? 0;
      byOpening.set(key, e);
    }

    const missed = advantage.filter((g) => g.result !== 'win');
    const pressureRow = (p: boolean) => pressure.find((r) => r.pressure === p);

    return {
      games: total,
      reviewed,
      results,
      accuracy: reviewed ? accSum / reviewed : null,
      perGame: reviewedGames ? { inaccuracies: sum('inaccuracies') / reviewedGames, mistakes: sum('mistakes') / reviewedGames, blunders: sum('blunders') / reviewedGames } : null,
      byTimeClass: [...byClass]
        .map(([timeClass, c]) => {
          const m = blundersByClass.get(timeClass);
          return {
            timeClass,
            games: c.games,
            reviewed: c.reviewed,
            results: c.results,
            accuracy: c.reviewed ? c.accSum / c.reviewed : null,
            blundersPerGame: m?.games ? m.blunders / m.games : null,
          };
        })
        .sort((a, b) => b.games - a.games),
      accuracyHistory: history,
      bucket: q.period === '3m' ? 'week' : 'month',
      ratingHistory: [...new Set(ratings.map((r) => r.time_class))].map((timeClass) => ({
        timeClass,
        points: ratings.filter((r) => r.time_class === timeClass).map((p) => ({ date: p.date, rating: p.rating })),
      })),
      phases: PHASES.map((phase) => ({ phase, ...moveStats(phases.find((p) => p.phase === phase)) })),
      pressure: pressure.length ? { normal: moveStats(pressureRow(false)), pressure: moveStats(pressureRow(true)) } : null,
      endings,
      advantage: {
        games: advantage.length,
        won: advantage.length - missed.length,
        missedCount: missed.length,
        missed: missed.slice(0, 8).map(
          (g): MissedWin => ({
            id: g.id,
            playedAt: new Date(g.played_at).toISOString(),
            opponent: g.opponent,
            opponentRating: g.opponent_rating,
            result: g.result as MissedWin['result'],
            best: g.best,
          }),
        ),
      },
      openings: [...byOpening.values()]
        .map(({ accSum: s, ...o }) => ({ ...o, accuracy: o.reviewed ? s / o.reviewed : null }))
        .sort((a, b) => b.games - a.games)
        .slice(0, 60),
    };
  });
};
