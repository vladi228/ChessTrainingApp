import { Chess } from 'chess.js';
import type { ChesscomGame } from '../src/chesscom/parse';

/** A Chess.com-style PGN (headers + moves with [%clk] comments). */
export function pgnFor(sans: string[], white: string, black: string, result: string, clocks = true): string {
  const chess = new Chess();
  const parts: string[] = [];
  sans.forEach((san, i) => {
    chess.move(san);
    const num = i % 2 === 0 ? `${i / 2 + 1}. ` : `${(i - 1) / 2 + 1}... `;
    const secs = 180 - i * 2;
    parts.push(`${num}${san}${clocks ? ` {[%clk 0:0${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}]}` : ''}`);
  });
  return `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n\n${parts.join(' ')} ${result}\n`;
}

let n = 0;
export function makeGame(opts: {
  sans: string[];
  white?: string;
  black?: string;
  whiteResult?: string;
  blackResult?: string;
  timeClass?: string;
  rules?: string;
  endTime?: number;
  accuracies?: { white: number; black: number };
}): ChesscomGame {
  const white = opts.white ?? 'TestPlayer';
  const black = opts.black ?? 'opponent_a';
  const whiteResult = opts.whiteResult ?? 'win';
  const blackResult = opts.blackResult ?? 'resigned';
  const result = whiteResult === 'win' ? '1-0' : blackResult === 'win' ? '0-1' : '1/2-1/2';
  n++;
  return {
    url: `https://www.chess.com/game/live/${1000 + n}`,
    pgn: pgnFor(opts.sans, white, black, result),
    time_control: '180',
    time_class: opts.timeClass ?? 'blitz',
    end_time: opts.endTime ?? 1_700_000_000 + n,
    rated: true,
    rules: opts.rules ?? 'chess',
    accuracies: opts.accuracies,
    white: { username: white, rating: 1500, result: whiteResult },
    black: { username: black, rating: 1450, result: blackResult },
  };
}

/** fetch stand-in: URL → JSON body, or a number for an HTTP error status. Records requested URLs. */
export function mockFetch(routes: Record<string, unknown>) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const body = routes[url];
    if (body === undefined) return new Response('not found', { status: 404 });
    if (typeof body === 'number') return new Response('error', { status: body });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fn, calls };
}
