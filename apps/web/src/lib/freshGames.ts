import type { ImportStatus } from '@chess/shared';
import { api } from './api';

/** Opening My games or Stats fetches new Chess.com games if the last fetch is older than this. */
export const STALE_MS = 5 * 60_000;

/** The status, with a fetch started if the last one is a while ago (and the user has a Chess.com username). */
export async function fetchIfStale(status: ImportStatus, hasUsername: boolean): Promise<ImportStatus> {
  const last = status.lastImportAt ? Date.parse(status.lastImportAt) : 0;
  if (!hasUsername || status.state === 'running' || !last || Date.now() - last < STALE_MS) return status;
  return api<ImportStatus>('/games/import', { method: 'POST' });
}
