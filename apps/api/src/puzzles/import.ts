// Imports puzzles from the Lichess puzzle database (CC0): https://database.lichess.org/#puzzles
// CSV columns: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
// Only puzzles with opening tags are kept, by default only those from the opening phase.

import { createInterface } from 'node:readline';
import { pipeline, type Readable } from 'node:stream';
import zlib from 'node:zlib';
import { isSafeFen, isUciMove } from '@chess/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { puzzles } from '../db/schema';

export const PUZZLE_DB_URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';

export interface PuzzleFilter {
  /** Only puzzles tagged with the "opening" theme (the opening phase of the game). */
  openingPhase: boolean;
  /** Lichess popularity, -100 to 100. */
  minPopularity: number;
  minPlays: number;
  /** Puzzles whose rating is still uncertain are left out. */
  maxDeviation: number;
}

export const DEFAULT_FILTER: PuzzleFilter = { openingPhase: true, minPopularity: 60, minPlays: 200, maxDeviation: 90 };

type NewPuzzle = typeof puzzles.$inferInsert;

const COLUMNS = ['PuzzleId', 'FEN', 'Moves', 'Rating', 'RatingDeviation', 'Popularity', 'NbPlays', 'Themes', 'GameUrl', 'OpeningTags'];
const ID = /^[A-Za-z0-9]{1,12}$/;
const TAG = /^[A-Za-z0-9_-]{1,120}$/;

/** One CSV row → a puzzle to keep, or null. No field contains a comma, so a plain split is enough. */
export function parsePuzzleRow(line: string, filter: PuzzleFilter): NewPuzzle | null {
  const f = line.split(',');
  if (f.length !== COLUMNS.length) return null;
  const [id, fen, moves, rating, deviation, popularity, plays, themes, gameUrl, tags] = f as [string, ...string[]];
  const openingTags = tags!.split(' ').filter(Boolean);
  const themeList = themes!.split(' ').filter(Boolean);
  const nums = [rating, deviation, popularity, plays].map(Number) as [number, number, number, number];
  if (!openingTags.length || !openingTags.every((t) => TAG.test(t))) return null;
  if (filter.openingPhase && !themeList.includes('opening')) return null;
  if (!nums.every(Number.isInteger)) return null;
  if (nums[2] < filter.minPopularity || nums[3] < filter.minPlays || nums[1] > filter.maxDeviation) return null;
  const moveList = moves!.split(' ');
  if (!ID.test(id) || !isSafeFen(fen!) || moveList.length < 2 || !moveList.every(isUciMove)) return null;
  return {
    id,
    fen: fen!,
    moves: moveList.join(' '),
    rating: nums[0],
    ratingDeviation: nums[1],
    popularity: nums[2],
    plays: nums[3],
    themes: themeList.filter((t) => TAG.test(t)),
    openingTags,
    family: openingTags[0]!,
    gameUrl: gameUrl?.startsWith('https://lichess.org/') ? gameUrl : null,
  };
}

/** Decompresses .zst input (Node 22.15+ has zstd built in). */
export function decompressed(input: Readable, name: string): Readable {
  if (!name.endsWith('.zst')) return input;
  const create = (zlib as unknown as { createZstdDecompress?: () => NodeJS.ReadWriteStream }).createZstdDecompress;
  if (!create) throw new Error('This Node.js has no zstd support: decompress the file first (zstd -d) and import the .csv');
  // pipeline() passes errors on (a broken download fails the import instead of hanging).
  return pipeline(input, create(), () => {}) as unknown as Readable;
}

export interface ImportProgress {
  read: number;
  kept: number;
}

export async function importPuzzles(
  db: Db,
  input: Readable,
  filter: PuzzleFilter = DEFAULT_FILTER,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportProgress> {
  const rl = createInterface({ input, crlfDelay: Infinity });
  const progress: ImportProgress = { read: 0, kept: 0 };
  let batch: NewPuzzle[] = [];
  const flush = async () => {
    if (!batch.length) return;
    await db
      .insert(puzzles)
      .values(batch)
      .onConflictDoUpdate({
        target: puzzles.id,
        set: {
          fen: sql`excluded.fen`,
          moves: sql`excluded.moves`,
          rating: sql`excluded.rating`,
          ratingDeviation: sql`excluded.rating_deviation`,
          popularity: sql`excluded.popularity`,
          plays: sql`excluded.plays`,
          themes: sql`excluded.themes`,
          openingTags: sql`excluded.opening_tags`,
          family: sql`excluded.family`,
          gameUrl: sql`excluded.game_url`,
        },
      });
    progress.kept += batch.length;
    batch = [];
    onProgress?.(progress);
  };
  let first = true;
  for await (const line of rl) {
    if (first) {
      first = false;
      if (line.startsWith('PuzzleId,')) {
        if (line.trim() !== COLUMNS.join(',')) throw new Error(`unexpected CSV columns: ${line.slice(0, 200)}`);
        continue;
      }
    }
    if (!line) continue;
    progress.read++;
    const row = parsePuzzleRow(line, filter);
    if (row) batch.push(row);
    if (batch.length >= 1000) await flush();
  }
  await flush();
  return progress;
}
