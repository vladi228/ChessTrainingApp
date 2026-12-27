import type { ImportStatus, OpeningBook } from '@chess/shared';
import { and, count, eq, max } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db';
import { chesscomArchives, games } from '../db/schema';
import { type ChesscomGame, gameFromChesscom } from './parse';

const API = 'https://api.chess.com/pub/player';
// Chess.com asks API clients to identify themselves.
const USER_AGENT = 'chess-training-app (self-hosted)';

type RunStatus = Pick<ImportStatus, 'state' | 'monthsTotal' | 'monthsDone' | 'imported' | 'error'>;
const IDLE: RunStatus = { state: 'idle', monthsTotal: 0, monthsDone: 0, imported: 0, error: null };

class ChesscomError extends Error {
  constructor(readonly code: 'chesscom_user_not_found' | 'chesscom_unavailable') {
    super(code);
  }
}

/** A month is complete once it's over: e.g. ".../games/2026/11" during December 2026. */
export function isPastMonth(archiveUrl: string, now = new Date()): boolean {
  const m = /\/(\d{4})\/(\d{2})$/.exec(archiveUrl);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return year < now.getUTCFullYear() || (year === now.getUTCFullYear() && month < now.getUTCMonth() + 1);
}

/**
 * Imports a user's games from Chess.com in the background (one import per user at a time).
 * Past months are fetched once and remembered; later runs only fetch new and current months.
 * Requests go one after another with a short pause, as Chess.com asks for.
 */
export class ChesscomImporter {
  private runs = new Map<string, RunStatus>();

  constructor(
    private readonly db: Db,
    private readonly book: OpeningBook,
    private readonly log: FastifyBaseLogger,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly pauseMs = 300,
  ) {}

  async status(userId: string): Promise<ImportStatus> {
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
      const { archives } = await this.getJson<{ archives: string[] }>(`${API}/${encodeURIComponent(username.toLowerCase())}/games/archives`);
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
        const complete = isPastMonth(url);
        await this.db
          .insert(chesscomArchives)
          .values({ userId, url, complete })
          .onConflictDoUpdate({ target: [chesscomArchives.userId, chesscomArchives.url], set: { complete, fetchedAt: new Date() } });
        run.monthsDone++;
        if (this.pauseMs) await sleep(this.pauseMs);
      }
      run.state = 'done';
      this.log.info({ userId, months: run.monthsDone, imported: run.imported }, 'chess.com import finished');
    } catch (err) {
      run.state = 'error';
      run.error = err instanceof ChesscomError ? err.code : 'chesscom_unavailable';
      this.log.warn({ userId, err }, 'chess.com import failed');
    }
  }

  /** GET with retries on rate limiting (429) and server errors. */
  private async getJson<T>(url: string): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      let res: Response | null = null;
      try {
        res = await this.fetchFn(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      } catch {
        // network error / timeout: retry below
      }
      if (res?.ok) return (await res.json()) as T;
      if (res?.status === 404) throw new ChesscomError('chesscom_user_not_found');
      if (attempt >= 3) throw new ChesscomError('chesscom_unavailable');
      await sleep(this.pauseMs ? 2000 * attempt : 0);
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
