import { type EngineResult, type EngineSearch, SearcherGone, type ServerEngineInfo } from '@chess/shared';
import { api } from '../lib/api';

/** The server's engines stopped answering (or are all busy): the review goes on without them. */
export class ServerEngineGone extends SearcherGone {}

/** How many positions the server's engines can search at once (0: none, or not logged in). */
export async function serverEngineInfo(): Promise<ServerEngineInfo> {
  try {
    return await api<ServerEngineInfo>('/engine', { signal: AbortSignal.timeout(5000) });
  } catch {
    return { slots: 0, name: null };
  }
}

export async function serverSearch(req: EngineSearch, signal: AbortSignal): Promise<EngineResult> {
  try {
    return await api<EngineResult>('/engine/search', { method: 'POST', body: req, signal });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ServerEngineGone(String(err));
  }
}
