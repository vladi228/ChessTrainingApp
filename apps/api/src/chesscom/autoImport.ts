import { isNotNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db';
import { users } from '../db/schema';
import type { ChesscomImporter } from './importer';

/** The first round waits this long after startup. */
const FIRST_DELAY_MS = 60_000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * Fetches new Chess.com games of every user with a Chess.com username, every few minutes, one
 * user after another (as the import button does: only the current month and months not yet final
 * are fetched, so a round is a couple of requests per user).
 */
export class AutoImporter {
  private readonly controller = new AbortController();
  private loop: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly importer: ChesscomImporter,
    private readonly log: FastifyBaseLogger,
    private readonly minutes: number,
  ) {}

  start(): void {
    this.loop ??= this.run();
  }

  async stop(): Promise<void> {
    this.controller.abort();
    await this.loop;
  }

  private async run(): Promise<void> {
    const signal = this.controller.signal;
    await sleep(FIRST_DELAY_MS, signal);
    while (!signal.aborted) {
      let rateLimited = false;
      try {
        rateLimited = (await this.importAll(signal)).rateLimited;
      } catch (err) {
        this.log.warn({ err }, 'automatic import failed');
      }
      // Chess.com said "too many requests": skip a round.
      if (rateLimited) this.log.warn('chess.com rate limit: automatic import pauses for a round');
      await sleep(this.minutes * 60_000 * (rateLimited ? 2 : 1), signal);
    }
  }

  /** One round: every user with a Chess.com username (stops early if Chess.com limits us). */
  async importAll(signal?: AbortSignal): Promise<{ users: number; rateLimited: boolean }> {
    const started = Date.now();
    const rows = await this.db.select({ id: users.id, chesscom: users.chesscomUsername }).from(users).where(isNotNull(users.chesscomUsername));
    let done = 0;
    for (const u of rows) {
      if (signal?.aborted) break;
      await this.importer.start(u.id, u.chesscom);
      done++;
      if (this.importer.rateLimitedAt >= started) return { users: done, rateLimited: true };
    }
    return { users: done, rateLimited: false };
  }
}
