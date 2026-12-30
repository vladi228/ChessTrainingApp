import { lookup } from 'node:dns/promises';
import type { EngineResult, EngineSearch, ServerEngineInfo } from '@chess/shared';
import { ApiError } from '../lib/errors';

export type LookupAll = (host: string) => Promise<string[]>;

const defaultLookup: LookupAll = async (host) => (await lookup(host, { all: true, family: 4 })).map((a) => a.address);

/** Who answers is looked up again after this long (pods come and go). */
const REFRESH_MS = 15_000;
/** A search waits this long for a free engine before giving up (other reviews are running). */
const QUEUE_MS = 60_000;
/** Background searches leave this many slots free for people reviewing. */
const RESERVED_SLOTS = 1;
/** After a person's search, background searches stay out of the way for this long. */
const FOREGROUND_QUIET_MS = 20_000;

interface Server {
  url: string;
  slots: number;
  active: number;
}

/**
 * The engine service's pods. A headless Kubernetes service answers DNS with every pod's address;
 * each pod says how many searches it runs at once (/info). Searches go to the least busy pod with
 * a free slot, or wait for one, so the pods never get more work than they have processes.
 */
export class EngineServers {
  private servers = new Map<string, Server>();
  private name: string | null = null;
  private refreshedAt = 0;
  private refreshing: Promise<void> | null = null;
  private waiters: (() => void)[] = [];
  /** People's searches waiting for a slot: background searches don't take one meanwhile. */
  private foregroundWaiting = 0;
  private foregroundAt = 0;

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly lookupFn: LookupAll = defaultLookup,
  ) {}

  async info(): Promise<ServerEngineInfo> {
    await this.refresh();
    let slots = 0;
    for (const s of this.servers.values()) slots += s.slots;
    return { slots, name: slots ? this.name : null };
  }

  /** Whether a person used the engines just now (the background review waits for a quiet moment). */
  busyWithPeople(): boolean {
    return this.foregroundWaiting > 0 || Date.now() - this.foregroundAt < FOREGROUND_QUIET_MS;
  }

  /**
   * One search. A `background` search (the server's own reviews) only takes a slot when no
   * person's search is waiting and RESERVED_SLOTS stay free, and it waits as long as it takes.
   */
  async search(req: EngineSearch, signal: AbortSignal, { background = false } = {}): Promise<EngineResult> {
    await this.refresh();
    const deadline = background ? Infinity : Date.now() + QUEUE_MS;
    let server: Server | undefined;
    if (!background) this.foregroundWaiting++;
    try {
      for (;;) {
        signal.throwIfAborted();
        server = background ? this.pickBackground() : this.pick();
        if (server) break;
        if (this.servers.size === 0) throw new ApiError(503, 'upstream_unavailable');
        if (!(await this.waitForSlot(deadline, signal))) throw new ApiError(503, 'busy');
        if (background) await this.refresh(); // pods may have come or gone meanwhile
      }
    } finally {
      if (!background) {
        this.foregroundWaiting--;
        this.foregroundAt = Date.now();
      }
    }

    server.active++;
    let res: Response;
    try {
      res = await this.fetchFn(`${server.url}/search`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal: AbortSignal.any([signal, AbortSignal.timeout((req.movetime ?? 0) + 45_000)]),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      this.drop(server);
      throw new ApiError(502, 'upstream_unavailable');
    } finally {
      server.active--;
      if (!background) this.foregroundAt = Date.now();
      this.wake();
    }
    if (res.status === 503) throw new ApiError(503, 'busy');
    if (!res.ok) {
      if (res.status >= 500) this.drop(server);
      throw new ApiError(502, 'upstream_unavailable');
    }
    return (await res.json()) as EngineResult;
  }

  private pickBackground(): Server | undefined {
    if (this.foregroundWaiting > 0) return undefined;
    let free = 0;
    for (const s of this.servers.values()) free += s.slots - s.active;
    return free > RESERVED_SLOTS ? this.pick() : undefined;
  }

  private pick(): Server | undefined {
    let best: Server | undefined;
    for (const s of this.servers.values()) {
      if (s.active >= s.slots) continue;
      if (!best || s.active / s.slots < best.active / best.slots) best = s;
    }
    return best;
  }

  /** A pod that failed is forgotten until the next lookup finds it (and it answers) again. */
  private drop(server: Server): void {
    for (const [ip, s] of this.servers) if (s === server) this.servers.delete(ip);
    this.refreshedAt = 0;
  }

  private waitForSlot(deadline: number, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        this.waiters = this.waiters.filter((w) => w !== wake);
        resolve(ok);
      };
      const wake = () => done(true);
      const onAbort = () => done(true); // the loop sees the abort
      // A background search wakes up now and then on its own (pods may have come back).
      const timer = setTimeout(() => done(deadline === Infinity), deadline === Infinity ? REFRESH_MS : Math.max(0, deadline - Date.now()));
      signal.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(wake);
    });
  }

  private wake(): void {
    for (const w of this.waiters.splice(0)) w();
  }

  private refresh(): Promise<void> {
    if (Date.now() - this.refreshedAt < REFRESH_MS) return Promise.resolve();
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
      this.refreshedAt = Date.now();
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<void> {
    let ips: string[];
    try {
      ips = await this.lookupFn(this.host);
    } catch {
      ips = []; // no pod is running (or the name doesn't exist): no engines
    }
    for (const ip of this.servers.keys()) if (!ips.includes(ip)) this.servers.delete(ip);
    await Promise.all(
      ips
        .filter((ip) => !this.servers.has(ip))
        .map(async (ip) => {
          const url = `http://${ip.includes(':') ? `[${ip}]` : ip}:${this.port}`;
          try {
            const res = await this.fetchFn(`${url}/info`, { signal: AbortSignal.timeout(3000) });
            if (!res.ok) return;
            const info = (await res.json()) as { slots?: number; name?: string | null };
            if (!Number.isInteger(info.slots) || info.slots! < 1) return;
            this.servers.set(ip, { url, slots: info.slots!, active: 0 });
            if (info.name) this.name = info.name;
          } catch {
            // not ready yet: tried again at the next lookup
          }
        }),
    );
    this.wake();
  }
}
