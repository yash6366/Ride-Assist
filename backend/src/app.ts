import express from 'express';
import cors, { CorsOptions } from 'cors';
import helmet from 'helmet';
import { env } from './config/env';
import { checkDatabaseHealth } from './config/database';
import { checkRedisHealth, globalRateLimiter } from './middleware/rateLimit';
import { errorHandler } from './middleware/errorHandler';
import { AppError } from './utils/errors';
import authRoutes from './routes/authRoutes';
import subscriptionRoutes from './routes/subscriptionRoutes';
import paymentRoutes from './routes/paymentRoutes';
import rideRoutes from './routes/rideRoutes';
import supportRoutes from './routes/supportRoutes';
import vehicleRoutes from './routes/vehicleRoutes';
import adminRoutes from './routes/adminRoutes';
import websitePaymentRoutes from './routes/websitePaymentRoutes';
import websiteRoutes from './routes/websiteRoutes';
import { razorpayWebhookHandler } from './webhooks/razorpayWebhook';

export function buildCorsOptions(allowedOrigins: string[] = env.CORS_ALLOWED_ORIGINS): CorsOptions {
  const allowSet = new Set(allowedOrigins);
  return {
    origin: (origin, callback) => {
      // Allow non-browser clients (mobile native HTTP, curl, server-to-server) with no Origin header
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowSet.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError('Origin is not allowed by CORS policy.', 403, 'CORS_ORIGIN_DENIED'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'x-razorpay-signature',
      'x-razorpay-event-id',
      'X-Order-Access-Token',
    ],
    optionsSuccessStatus: 204,
  };
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors(buildCorsOptions()));

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    })
  );

  app.use(globalRateLimiter);

  app.get('/health/live', (_req, res) => {
    res.json({
      success: true,
      service: 'rideassist-backend',
      status: 'live',
      timestamp: new Date().toISOString(),
    });
  });

  const readinessHandler = async (_req: express.Request, res: express.Response) => {
    const [dbHealth, redisHealth] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(),
    ]);
    const allOk = dbHealth.ok && redisHealth.ok;
    res.status(allOk ? 200 : 503).json({
      success: allOk,
      service: 'rideassist-backend',
      phase: 2,
      status: allOk ? 'healthy' : 'degraded',
      checks: {
        database: { status: dbHealth.ok ? 'up' : 'down' },
        redis: { status: redisHealth.ok ? 'up' : 'down', mode: redisHealth.mode },
      },
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/health', readinessHandler);
  app.get('/health/ready', readinessHandler);

  // Razorpay webhooks mounted before rate-limited API routes (raw body preserved above)
  app.post('/api/v1/webhooks/razorpay', razorpayWebhookHandler);

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/subscriptions', subscriptionRoutes);
  app.use('/api/v1/payments', paymentRoutes);
  app.use('/api/v1/rides', rideRoutes);
  app.use('/api/v1/support', supportRoutes);
  app.use('/api/v1/vehicles', vehicleRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/website/payments', websitePaymentRoutes);
  app.use('/api/v1/website', websiteRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Requested endpoint does not exist.',
      },
    });
  });

  app.use(errorHandler);
  return app;
}
