// Requests to the Chess.com public API (https://www.chess.com/news/view/published-data-api).

export const CHESSCOM_API = 'https://api.chess.com/pub/player';
// Chess.com asks API clients to identify themselves.
const USER_AGENT = 'chess-training-app (self-hosted)';

export class ChesscomError extends Error {
  constructor(readonly code: 'chesscom_user_not_found' | 'chesscom_rate_limited' | 'chesscom_unavailable') {
    super(code);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET JSON, retrying rate limiting (429), server errors and network errors a couple of times. */
export async function chesscomGet<T>(url: string, fetchFn: typeof fetch, retryDelayMs = 2000): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetchFn(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
    } catch {
      // network error / timeout: retry below
    }
    if (res?.ok) return (await res.json()) as T;
    if (res?.status === 404) throw new ChesscomError('chesscom_user_not_found');
    if (attempt >= 3) throw new ChesscomError(res?.status === 429 ? 'chesscom_rate_limited' : 'chesscom_unavailable');
    await sleep(retryDelayMs * attempt);
  }
}
