import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { type GameRow, games } from '../db/schema';

/** How long a claimed game stays with whoever is reviewing it (renewed while the review runs). */
export const CLAIM_MINUTES = 10;

/**
 * Claims the newest rated game that has no review and isn't being reviewed: one user's, or
 * (the background review) anyone's who has server reviews on. Games are claimed one at a time, so the browser's queue
 * and the server's never review the same game.
 */
export async function claimNextGame(db: Db, { userId, minutes = CLAIM_MINUTES }: { userId?: string; minutes?: number } = {}): Promise<GameRow | null> {
  // The background review only takes games of users an admin turned it on for.
  const ofUser = userId
    ? sql`and g.user_id = ${userId}`
    : sql`and exists (select 1 from users u where u.id = g.user_id and u.server_review)`;
  const claimed = await db.execute<{ id: string }>(sql`
    update games set review_claimed_until = now() + make_interval(mins => ${minutes})
    where id = (
      select g.id from games g
      where g.rated and g.plies > 0 ${ofUser}
        and not exists (select 1 from game_analyses a where a.game_id = g.id)
        and (g.review_claimed_until is null or g.review_claimed_until < now())
      order by g.played_at desc
      limit 1
      for update skip locked
    )
    returning id`);
  const id = claimed.rows[0]?.id;
  if (!id) return null;
  const [game] = await db.select().from(games).where(eq(games.id, id));
  return game ?? null;
}

/** Keeps a claim (`minutes` from now), or gives it up (null). */
export async function setClaim(db: Db, gameId: string, minutes: number | null, userId?: string): Promise<void> {
  const until = minutes === null ? null : sql`now() + make_interval(mins => ${minutes})`;
  await db
    .update(games)
    .set({ reviewClaimedUntil: until })
    .where(userId ? and(eq(games.id, gameId), eq(games.userId, userId)) : eq(games.id, gameId));
}

/** Rated games of a user: how many, how many reviewed, how many left to review. */
export async function reviewCounts(db: Db, userId: string): Promise<{ rated: number; reviewed: number; pending: number }> {
  const res = await db.execute<{ rated: number; reviewed: number; pending: number }>(sql`
    select count(*)::int as rated,
           count(a.game_id)::int as reviewed,
           count(*) filter (where a.game_id is null and g.plies > 0)::int as pending
    from games g left join game_analyses a on a.game_id = g.id
    where g.user_id = ${userId} and g.rated`);
  return res.rows[0] ?? { rated: 0, reviewed: 0, pending: 0 };
}
