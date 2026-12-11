import { createApp } from './app';
import { ensureDatabaseReady } from './config/database';
import { env } from './config/env';
import {
  closeRateLimitStore,
  getRateLimitStoreMode,
  initializeRateLimitStore,
} from './middleware/rateLimit';
import { logger } from './utils/logger';

async function start(): Promise<void> {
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

  const shutdown = async () => {
    server.close();
    await closeRateLimitStore();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}

start().catch((err) => {
  logger.error('Failed to start RideAssist Backend API', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
