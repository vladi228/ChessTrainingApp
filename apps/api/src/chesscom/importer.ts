import type { ImportStatus, OpeningBook } from '@chess/shared';
import { and, count, eq, max } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db';
import { chesscomArchives, games } from '../db/schema';
import { CHESSCOM_API, ChesscomError, chesscomGet } from './client';
import { type ChesscomGame, gameFromChesscom } from './parse';

type RunStatus = Pick<ImportStatus, 'state' | 'monthsTotal' | 'monthsDone' | 'imported' | 'error'>;
const IDLE: RunStatus = { state: 'idle', monthsTotal: 0, monthsDone: 0, imported: 0, error: null };

/**
 * Days after a month ends before its archive counts as final. Chess.com's API serves cached
 * copies (its docs: refreshed at most every 12–24 hours), so right after the month ends the
 * archive can still miss the last games; fetched again within these days, it gets them.
 */
export const ARCHIVE_SETTLE_DAYS = 3;

/** A month's archive is final (never fetched again) once the month has been over for a few days. */
export function isSettledMonth(archiveUrl: string, now = new Date()): boolean {
  const m = /\/(\d{4})\/(\d{2})$/.exec(archiveUrl);
  if (!m) return false;
  // Date.UTC with month = MM (1-based) is the first day of the next month.
  const monthEnd = Date.UTC(Number(m[1]), Number(m[2]), 1);
  return now.getTime() >= monthEnd + ARCHIVE_SETTLE_DAYS * 86_400_000;
}

/**
 * Imports a user's games from Chess.com in the background (one import per user at a time).
 * Past months are fetched once and remembered; later runs only fetch new and current months.
 * Requests go one after another with a short pause, as Chess.com asks for.
 */
export class ChesscomImporter {
  private runs = new Map<string, RunStatus>();
  /** When Chess.com last answered "too many requests" (after retries): the automatic import backs off. */
  rateLimitedAt = 0;

  constructor(
    private readonly db: Db,
    private readonly book: OpeningBook,
    private readonly log: FastifyBaseLogger,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly pauseMs = 300,
  ) {}

  async status(userId: string): Promise<Omit<ImportStatus, 'autoImportMinutes'>> {
    const run = this.runs.get(userId) ?? IDLE;
    const [last] = await this.db
      .select({ at: max(chesscomArchives.fetchedAt) })
      .from(chesscomArchives)
      .where(eq(chesscomArchives.userId, userId));
    const [total] = await this.db.select({ n: count() }).from(games).where(eq(games.userId, userId));
    return { ...run, lastImportAt: last?.at?.toISOString() ?? null, totalGames: total?.n ?? 0 };
  }

  /** Starts an import unless one is already running. Returns the promise for tests. */
  start(userId: string, chesscomUsername: string | null): Promise<void> {
    if (this.runs.get(userId)?.state === 'running') return Promise.resolve();
    if (!chesscomUsername) {
      this.runs.set(userId, { ...IDLE, state: 'error', error: 'no_chesscom_username' });
      return Promise.resolve();
    }
    const run: RunStatus = { ...IDLE, state: 'running' };
    this.runs.set(userId, run);
    return this.run(userId, chesscomUsername, run);
  }

  private async run(userId: string, username: string, run: RunStatus) {
    try {
      const { archives } = await this.getJson<{ archives: string[] }>(`${CHESSCOM_API}/${encodeURIComponent(username.toLowerCase())}/games/archives`);
      const done = await this.db
        .select({ url: chesscomArchives.url })
        .from(chesscomArchives)
        .where(and(eq(chesscomArchives.userId, userId), eq(chesscomArchives.complete, true)));
      const skip = new Set(done.map((d) => d.url));
      const todo = archives.filter((url) => !skip.has(url));
      run.monthsTotal = todo.length;

      for (const url of todo) {
        const month = await this.getJson<{ games: ChesscomGame[] }>(url);
        const rows = month.games.map((g) => gameFromChesscom(g, username, userId, this.book)).filter((r) => r !== null);
        for (let i = 0; i < rows.length; i += 200) {
          const inserted = await this.db
            .insert(games)
            .values(rows.slice(i, i + 200))
            .onConflictDoNothing({ target: [games.userId, games.url] })
            .returning({ id: games.id });
          run.imported += inserted.length;
        }
        const complete = isSettledMonth(url);
        await this.db
          .insert(chesscomArchives)
          .values({ userId, url, complete })
          .onConflictDoUpdate({ target: [chesscomArchives.userId, chesscomArchives.url], set: { complete, fetchedAt: new Date() } });
        run.monthsDone++;
        if (this.pauseMs) await sleep(this.pauseMs);
      }
      run.state = 'done';
      // The automatic import runs often: only runs that found games are worth a line.
      this.log[run.imported ? 'info' : 'debug']({ userId, months: run.monthsDone, imported: run.imported }, 'chess.com import finished');
    } catch (err) {
      run.state = 'error';
      if (err instanceof ChesscomError && err.code === 'chesscom_rate_limited') this.rateLimitedAt = Date.now();
      run.error = err instanceof ChesscomError && err.code === 'chesscom_user_not_found' ? err.code : 'chesscom_unavailable';
      this.log.warn({ userId, err }, 'chess.com import failed');
    }
  }

  private getJson<T>(url: string): Promise<T> {
    return chesscomGet<T>(url, this.fetchFn, this.pauseMs ? 2000 : 0);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
