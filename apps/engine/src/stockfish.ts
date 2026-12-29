import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { type EngineResult, type EngineSearch, parseBestMove, parseInfoLine, SearchCollector, searchCommands } from '@chess/shared';

const START_TIMEOUT_MS = 15_000;
/** After `stop`, Stockfish answers with its bestmove at once; a process that doesn't is stuck. */
const STOP_GRACE_MS = 5_000;

export class EngineProcessError extends Error {}

/**
 * One native Stockfish process (UCI over stdin/stdout), one search at a time. Searches use one
 * thread: several processes on several positions use the cores better than one process with
 * many threads on short searches.
 */
export class StockfishProcess {
  name = 'Stockfish';
  busy = false;
  dead = false;
  lastUsed = Date.now();

  private readonly child: ChildProcessWithoutNullStreams;
  private listener: ((line: string) => void) | null = null;
  private onExit: ((err: Error) => void) | null = null;

  private constructor(path: string) {
    this.child = spawn(path, [], { stdio: 'pipe' });
    this.child.stdin.on('error', () => {}); // a dead process: reported through 'exit'
    createInterface({ input: this.child.stdout }).on('line', (line) => this.listener?.(line));
    const exited = (reason: string) => {
      this.dead = true;
      this.onExit?.(new EngineProcessError(reason));
    };
    this.child.on('error', (err) => exited(`stockfish failed: ${err.message}`));
    this.child.on('exit', (code, signal) => exited(`stockfish exited (${signal ?? code})`));
  }

  static async start(path: string, hashMb: number): Promise<StockfishProcess> {
    const p = new StockfishProcess(path);
    try {
      await p.exchange(['uci'], (line) => {
        if (line.startsWith('id name ')) p.name = line.slice('id name '.length);
        return line === 'uciok';
      }, START_TIMEOUT_MS);
      await p.exchange(
        ['setoption name Threads value 1', `setoption name Hash value ${hashMb}`, 'setoption name MultiPV value 2', 'isready'],
        (line) => line === 'readyok',
        START_TIMEOUT_MS,
      );
    } catch (err) {
      p.kill();
      throw err;
    }
    return p;
  }

  /**
   * Searches one position. If `signal` aborts, the search is stopped and the result (shallower)
   * still comes back: the process is free again only once Stockfish has answered.
   */
  search(req: EngineSearch, signal?: AbortSignal): Promise<EngineResult> {
    const collector = SearchCollector.forFen(req.fen);
    let best: string | null = null;
    const limit = (req.movetime ?? 0) + 30_000;
    const stop = () => {
      if (!this.dead) this.send('stop');
    };
    signal?.addEventListener('abort', stop, { once: true });
    return this.exchange(
      searchCommands(req),
      (line) => {
        const done = parseBestMove(line);
        if (done) {
          best = done.move;
          return true;
        }
        const info = parseInfoLine(line);
        if (info) collector.info(info);
        return false;
      },
      limit,
      stop,
    )
      .then(() => collector.result(best))
      .finally(() => signal?.removeEventListener('abort', stop));
  }

  kill(): void {
    this.dead = true;
    this.child.kill('SIGKILL');
  }

  /**
   * Sends commands, then reads lines until `until` says the answer is complete. After `timeoutMs`
   * the process gets `onTimeout` (e.g. a `stop`) and a few more seconds; then it is killed.
   */
  private exchange(commands: string[], until: (line: string) => boolean, timeoutMs: number, onTimeout?: () => void): Promise<void> {
    if (this.dead) return Promise.reject(new EngineProcessError('stockfish is not running'));
    return new Promise<void>((resolve, reject) => {
      let killTimer: NodeJS.Timeout | undefined;
      const timer = setTimeout(() => {
        onTimeout?.();
        killTimer = setTimeout(() => {
          finish();
          this.kill();
          reject(new EngineProcessError('stockfish did not answer'));
        }, onTimeout ? STOP_GRACE_MS : 0);
      }, timeoutMs);
      const finish = () => {
        clearTimeout(timer);
        clearTimeout(killTimer);
        this.listener = null;
        this.onExit = null;
      };
      this.listener = (line) => {
        if (!until(line)) return;
        finish();
        resolve();
      };
      this.onExit = (err) => {
        finish();
        reject(err);
      };
      for (const cmd of commands) this.send(cmd);
    });
  }

  private send(cmd: string): void {
    this.child.stdin.write(`${cmd}\n`);
  }
}
