// Admin commands, run inside the API container:
//   k -n chess exec deploy/chess-api -- node dist/cli.js invite --admin
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { createInvite } from './auth/invites';
import { hashPassword } from './auth/password';
import { deleteUserSessions } from './auth/session';
import { loadConfig } from './config';
import { createDb } from './db';
import { users } from './db/schema';
import { DEFAULT_FILTER, decompressed, importPuzzles, PUZZLE_DB_URL } from './puzzles/import';

const HELP = `Usage: cli <command>

  invite [--admin] [--note TEXT] [--days N]   create an invite code (default: 7 days)
  reset-password USERNAME                     set a new random password, log out everywhere
  set-admin USERNAME [--off]                  give (or take away) admin rights
  users                                       list users
  import-puzzles [FILE|URL] [--all-phases] [--min-popularity N] [--min-plays N] [--max-deviation N]
                                              import puzzles from the Lichess puzzle database
                                              (default: download ${PUZZLE_DB_URL};
                                              a .csv or .csv.zst file works too). Run again to update.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    admin: { type: 'boolean', default: false },
    off: { type: 'boolean', default: false },
    note: { type: 'string' },
    days: { type: 'string' },
    'all-phases': { type: 'boolean', default: false },
    'min-popularity': { type: 'string' },
    'min-plays': { type: 'string' },
    'max-deviation': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
const [command, arg] = positionals;

const { pool, db } = createDb(loadConfig());

async function findUser(username: string | undefined) {
  if (!username) throw new Error('missing USERNAME');
  const [user] = await db.select().from(users).where(eq(users.username, username.toLowerCase())).limit(1);
  if (!user) throw new Error(`no user "${username}"`);
  return user;
}

try {
  switch (command) {
    case 'invite': {
      const invite = await createInvite(db, {
        makesAdmin: values.admin,
        note: values.note,
        days: values.days ? Number(values.days) : undefined,
      });
      console.log(`Invite code: ${invite.code}${invite.makesAdmin ? '  (admin)' : ''}`);
      console.log(`Valid until: ${invite.expiresAt.toISOString()}`);
      console.log('Register at: /register?code=' + invite.code);
      break;
    }
    case 'reset-password': {
      const user = await findUser(arg);
      const password = randomBytes(12).toString('base64url');
      await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id));
      await deleteUserSessions(db, user.id);
      console.log(`New password for ${user.username}: ${password}`);
      console.log('Change it after logging in (Settings).');
      break;
    }
    case 'set-admin': {
      const user = await findUser(arg);
      await db.update(users).set({ isAdmin: !values.off }).where(eq(users.id, user.id));
      console.log(`${user.username} is ${values.off ? 'no longer' : 'now'} an admin`);
      break;
    }
    case 'users': {
      const rows = await db.select().from(users).orderBy(users.createdAt);
      for (const u of rows) console.log(`${u.username}${u.isAdmin ? ' (admin)' : ''}${u.serverReview ? ' (server reviews)' : ''}  since ${u.createdAt.toISOString().slice(0, 10)}`);
      if (rows.length === 0) console.log('no users yet');
      break;
    }
    case 'import-puzzles': {
      const source = arg ?? PUZZLE_DB_URL;
      const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
      const filter = {
        openingPhase: !values['all-phases'],
        minPopularity: num(values['min-popularity'], DEFAULT_FILTER.minPopularity),
        minPlays: num(values['min-plays'], DEFAULT_FILTER.minPlays),
        maxDeviation: num(values['max-deviation'], DEFAULT_FILTER.maxDeviation),
      };
      if (!Object.values(filter).every((v) => typeof v === 'boolean' || Number.isFinite(v))) throw new Error('bad number in options');
      let input: Readable;
      if (/^https?:\/\//.test(source)) {
        console.log(`Downloading ${source} …`);
        const res = await fetch(source);
        if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
        input = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
      } else {
        input = createReadStream(source);
      }
      console.log(`Keeping puzzles with opening tags${filter.openingPhase ? ' from the opening phase' : ''}, popularity ≥ ${filter.minPopularity}, plays ≥ ${filter.minPlays}, rating deviation ≤ ${filter.maxDeviation}`);
      let shown = 0;
      const done = await importPuzzles(db, decompressed(input, source), filter, (p) => {
        if (p.kept - shown >= 20_000) {
          shown = p.kept;
          console.log(`  ${p.read.toLocaleString('en')} read, ${p.kept.toLocaleString('en')} kept`);
        }
      });
      console.log(`Done: ${done.read.toLocaleString('en')} puzzles read, ${done.kept.toLocaleString('en')} imported or updated.`);
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = command && !values.help ? 1 : 0;
  }
} catch (err) {
  // Drizzle wraps driver errors ("Failed query: ..."); the useful Postgres message is in `cause`.
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : null;
  console.error(cause ? `Error: ${cause}` : err instanceof Error ? err.message : err);
  if (cause && /relation .* does not exist/.test(cause)) {
    console.error('The tables are missing: did the migrate Job finish? (k -n chess get job chess-migrate)');
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
