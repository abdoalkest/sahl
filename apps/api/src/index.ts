import { createApp } from './app.js';
import { env } from './env.js';
import { disconnectPrisma } from './db/prisma.js';
import { logger } from './lib/logger.js';

const app = createApp();

/** The host imports this default when it runs the app as a service. */
export default app;
const server = app.listen(env.port, () => {
  logger.info('api_listening', {
    port: env.port,
    env: env.nodeEnv,
    database: env.databaseUrl ? 'configured' : 'not_configured',
  });
});

async function shutdown(signal: string): Promise<void> {
  logger.info('shutting_down', { signal });
  server.close(() => {
    void disconnectPrisma().finally(() => process.exit(0));
  });
  // Do not hang forever on a stuck socket.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
