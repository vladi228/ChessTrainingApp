import { type OpeningBook, type PositionEval, reviewGame } from '@chess/shared';
import { Chess } from 'chess.js';
import { ApiError } from '../lib/errors';

/** Replays a game's PGN and reviews it from the client's engine evaluations (one per position). */
export function buildReview(pgn: string, evals: PositionEval[], book: OpeningBook) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });
  if (history.length === 0 || evals.length !== history.length + 1) throw new ApiError(400, 'invalid_input');

  const fens = [history[0]!.before, ...history.map((m) => m.after)];
  const { book: inBook } = book.classify(fens);
  const whiteStarts = fens[0]!.split(' ')[1] !== 'b';
  const review = reviewGame(
    evals,
    history.map((m, i) => ({ uci: m.lan, book: inBook[i + 1]! })),
    whiteStarts,
    fens,
  );
  return { history, review, whiteStarts };
}
