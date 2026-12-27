// Applies pending SQL migrations from ../drizzle. Runs as a Kubernetes Job before the API
// starts (never on API startup, so several replicas can't race each other).
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig } from './config';
import { createDb } from './db';

const { pool, db } = createDb(loadConfig());
const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
try {
  await migrate(db, { migrationsFolder });
  console.log('migrations applied');
} finally {
  await pool.end();
}
