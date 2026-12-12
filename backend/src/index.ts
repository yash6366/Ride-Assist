import { createApp } from './app';
import { closeDatabasePool, ensureDatabaseReady } from './config/database';
import { env } from './config/env';
import {
  closeRateLimitStore,
  getRateLimitStoreMode,
  initializeRateLimitStore,
} from './middleware/rateLimit';
import { logger } from './utils/logger';

async function start(): Promise<void> {
  if (env.NODE_ENV === 'production' && env.INITIAL_ADMIN_PASSWORD) {
    logger.warn(
      'INITIAL_ADMIN_PASSWORD is still set in the runtime environment; remove it after initial super_admin bootstrap.'
    );
  }

  await ensureDatabaseReady();
  await initializeRateLimitStore();
  const app = createApp();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('RideAssist Backend API started', {
      port: env.PORT,
      env: env.NODE_ENV,
      otpMode: env.OTP_MODE,
      rateLimitStoreMode: getRateLimitStoreMode().mode,
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down RideAssist Backend API', { signal });
    const forceTimer = setTimeout(() => {
      logger.error('Forced exit after graceful shutdown timeout');
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await closeRateLimitStore();
    await closeDatabasePool();
    clearTimeout(forceTimer);
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

start().catch((err) => {
  logger.error('Failed to start RideAssist Backend API', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
