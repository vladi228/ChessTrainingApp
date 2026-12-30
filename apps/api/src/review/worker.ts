import {
  type EngineResult,
  gameOverResult,
  medianDepth,
  type OpeningBook,
  type ReviewSearcher,
  SearcherGone,
  searchGame,
} from '@chess/shared';
import { Chess } from 'chess.js';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db';
import type { EngineServers } from '../engine/servers';
import { ApiError } from '../lib/errors';
import { CLAIM_MINUTES, claimNextGame, setClaim } from './queue';
import { saveAnalysis } from './save';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/** Nothing to review: look again after this long (new games get imported). */
const IDLE_MS = 5 * 60_000;
/** The engines were busy with people or unreachable: try again after this long. */
const BACKOFF_MS = 30_000;
/** A game that can't be reviewed isn't tried again for a day. */
const FAILED_CLAIM_MINUTES = 24 * 60;

export interface ReviewWorkerStatus {
  enabled: boolean;
  /** The game being reviewed right now, and whose it is. */
  current: { gameId: string; userId: string; done: number; total: number } | null;
}

/**
 * Reviews rated games on the engine service when nobody else is using it, newest first, one game
 * at a time. It leaves a slot free for people reviewing in the browser and never overwrites a
 * review saved meanwhile.
 */
export class ReviewWorker {
  private readonly controller = new AbortController();
  private loop: Promise<void> | null = null;
  private current: ReviewWorkerStatus['current'] = null;

  constructor(
    private readonly db: Db,
    private readonly servers: EngineServers,
    private readonly book: OpeningBook,
    private readonly log: FastifyBaseLogger,
    private readonly depth: number,
  ) {}

  start(): void {
    this.loop ??= this.run().catch((err) => this.log.error({ err }, 'review worker stopped'));
  }

  async stop(): Promise<void> {
    this.controller.abort();
    await this.loop;
  }

  status(): ReviewWorkerStatus {
    return { enabled: true, current: this.current && { ...this.current } };
  }

  private async run(): Promise<void> {
    const signal = this.controller.signal;
    while (!signal.aborted) {
      try {
        const wait = await this.reviewNext(signal);
        if (wait) await sleep(wait, signal);
      } catch (err) {
        if (signal.aborted) break;
        this.log.warn({ err }, 'background review failed');
        await sleep(BACKOFF_MS, signal);
      }
    }
  }

  /** Reviews one game (if the engines are free and there is one); returns how long to wait before the next. */
  async reviewNext(signal: AbortSignal = this.controller.signal): Promise<number> {
    if (this.servers.busyWithPeople()) return BACKOFF_MS;
    const slots = (await this.servers.info()).slots;
    if (slots < 2) return IDLE_MS; // the one slot stays free for people

    const game = await claimNextGame(this.db);
    if (!game) return IDLE_MS;
    const renew = setInterval(() => void setClaim(this.db, game.id, CLAIM_MINUTES).catch(() => {}), (CLAIM_MINUTES * 60_000) / 2);
    try {
      const chess = new Chess();
      chess.loadPgn(game.pgn);
      const history = chess.history({ verbose: true });
      const fens = [history[0]!.before, ...history.map((m) => m.after)];
      const moves = history.map((m) => m.lan);
      const book = this.book.classify(fens).book;
      this.current = { gameId: game.id, userId: game.userId, done: 0, total: fens.length };

      const searcher: ReviewSearcher<AbortSignal> = {
        server: true,
        search: async (fen, limits, sig, searchmoves, h) => {
          const over = gameOverResult(fen);
          if (over) return over;
          try {
            return await this.servers.search(
              { fen, depth: limits.depth, movetime: limits.movetime, searchmoves, startFen: h?.startFen, moves: h?.moves },
              sig,
              { background: true },
            );
          } catch (err) {
            if (err instanceof ApiError) throw new SearcherGone(err.code);
            throw err;
          }
        },
      };
      const started = Date.now();
      const result = await searchGame({
        fens,
        moves,
        book,
        depth: this.depth,
        searchers: Array.from({ length: slots - 1 }, () => ({ ...searcher })),
        refuter: searcher,
        signal,
        onProgress: ({ done, more }) => {
          if (!this.current) return;
          if (more) this.current.total += more;
          if (done) this.current.done += done;
        },
      });
      const engine = `${(await this.servers.info()).name ?? 'Stockfish'} · server ×${slots - 1} (background)`;
      const saved = await saveAnalysis(
        this.db,
        game,
        { evals: result.evals as EngineResult[], depth: medianDepth(result.depths, this.depth), engine },
        this.book,
        { onlyIfMissing: true },
      );
      this.log.info({ gameId: game.id, plies: moves.length, seconds: Math.round((Date.now() - started) / 1000), saved }, 'background review');
      return 0;
    } catch (err) {
      if (signal.aborted) {
        await setClaim(this.db, game.id, null).catch(() => {});
        throw err;
      }
      if (err instanceof SearcherGone) {
        await setClaim(this.db, game.id, null);
        return BACKOFF_MS;
      }
      // Something about this game (e.g. its PGN): don't try it again soon.
      this.log.warn({ err, gameId: game.id }, 'background review: game skipped');
      await setClaim(this.db, game.id, FAILED_CLAIM_MINUTES);
      return 0;
    } finally {
      clearInterval(renew);
      this.current = null;
    }
  }
}
