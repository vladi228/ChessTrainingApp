import { loadConfig } from '../src/config';

/** Same database server as development (or CI's service), separate "chess_test" database. */
export const testConfig = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'chess_test' });
