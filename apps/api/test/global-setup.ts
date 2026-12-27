import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { createDb } from '../src/db';
import { testConfig } from './env';

export default async function setup() {
  const config = testConfig();
  // Create the test database if needed (connect to the default one first).
  const admin = new pg.Client({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: 'postgres',
  });
  await admin.connect();
  const exists = await admin.query('select 1 from pg_database where datname = $1', [config.DB_NAME]);
  if (exists.rowCount === 0) await admin.query(`create database "${config.DB_NAME}"`);
  await admin.end();

  const { pool, db } = createDb(config);
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await pool.end();
}
