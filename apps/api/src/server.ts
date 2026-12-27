import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db';

const config = loadConfig();
const { pool, db } = createDb(config);
const app = await buildApp({ config, db, pingDb: async () => void (await pool.query('select 1')) });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: config.HOST, port: config.PORT });
