/** What the pool needs from an engine process (StockfishProcess, or a fake in tests). */
export interface PooledProcess {
  busy: boolean;
  dead: boolean;
  lastUsed: number;
  kill(): void;
}

export class PoolBusyError extends Error {}

/**
 * Up to `size` engine processes, started only when a search needs one and stopped after
 * `idleMs` without work: an idle server runs no engine at all (no CPU, little memory).
 * Searches beyond `size` wait in line (at most `maxQueue`).
 */
export class ProcessPool<P extends PooledProcess> {
  private procs: P[] = [];
  private starting = 0;
  private waiting: { resolve: (p: P) => void; reject: (err: Error) => void }[] = [];
  private readonly reaper: NodeJS.Timeout;

  constructor(
    private readonly opts: { size: number; idleMs: number; maxQueue: number; start: () => Promise<P> },
  ) {
    this.reaper = setInterval(() => this.reap(), Math.max(1000, Math.min(10_000, opts.idleMs / 2)));
    this.reaper.unref();
  }

  get size(): number {
    return this.opts.size;
  }

  stats(): { running: number; busy: number; queued: number } {
    return { running: this.procs.length, busy: this.procs.filter((p) => p.busy).length, queued: this.waiting.length };
  }

  /** Runs `fn` on a free process (started if needed); the process is free again when `fn` settles. */
  async run<T>(fn: (p: P) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const p = await this.acquire(signal);
    try {
      return await fn(p);
    } finally {
      this.release(p);
    }
  }

  /** Stops processes that had nothing to do for `idleMs`. */
  reap(now = Date.now()): void {
    for (const p of this.procs) {
      if (!p.busy && now - p.lastUsed >= this.opts.idleMs) p.kill();
    }
    this.procs = this.procs.filter((p) => !p.dead);
  }

  close(): void {
    clearInterval(this.reaper);
    for (const p of this.procs) p.kill();
    this.procs = [];
    for (const w of this.waiting.splice(0)) w.reject(new PoolBusyError('shutting down'));
  }

  private async acquire(signal?: AbortSignal): Promise<P> {
    signal?.throwIfAborted();
    this.procs = this.procs.filter((p) => !p.dead);
    const idle = this.procs.find((p) => !p.busy);
    if (idle) {
      idle.busy = true;
      return idle;
    }
    if (this.procs.length + this.starting < this.opts.size) {
      this.starting++;
      try {
        const p = await this.opts.start();
        p.busy = true;
        this.procs.push(p);
        return p;
      } finally {
        this.starting--;
      }
    }
    if (this.waiting.length >= this.opts.maxQueue) throw new PoolBusyError('too many searches waiting');
    return new Promise<P>((resolve, reject) => {
      const entry = {
        resolve: (p: P) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(p);
        },
        reject,
      };
      const onAbort = () => {
        this.waiting.splice(this.waiting.indexOf(entry), 1);
        reject(signal!.reason as Error);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.push(entry);
    });
  }

  private release(p: P): void {
    p.lastUsed = Date.now();
    if (p.dead) {
      this.procs = this.procs.filter((q) => q !== p);
      // Its place is free: the next waiting search starts a new process.
      const next = this.waiting.shift();
      if (next) this.acquire().then(next.resolve, next.reject);
      return;
    }
    const next = this.waiting.shift();
    if (next) next.resolve(p); // stays busy, handed over
    else p.busy = false;
  }
}
