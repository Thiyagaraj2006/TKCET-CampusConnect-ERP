import { env } from './config/env.js';
import { closeDb } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

async function startServer() {
  await runMigrations();

  if (env.nodeEnv !== 'production' || process.env.SEED_ON_BOOT === 'true') {
    await seedDatabase();
  } else {
    console.log('[seed] Production mode detected; skipping automatic demo seed.');
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`CampusConnect CCMS API listening on http://localhost:${env.port} (${env.nodeEnv}, db=${env.dbClient})`);
  });

  let shuttingDown = false;
  async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[shutdown] Received ${signal}. Closing HTTP server and database connection...`);

    const forceTimer = setTimeout(() => {
      console.error('[shutdown] Force exiting after timeout.');
      closeDb().finally(() => process.exit(1));
    }, 10_000);
    forceTimer.unref();

    server.close(async () => {
      await closeDb();
      console.log('[shutdown] Clean shutdown complete.');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[startup] Fatal error:', err);
  process.exit(1);
});
