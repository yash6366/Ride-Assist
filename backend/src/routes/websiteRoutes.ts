import { Router } from 'express';
import { env } from '../config/env';
import { supportRequestRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { websiteSupportRequestSchema } from '../models/phase2Schemas';
import { createWebsiteSupportRequest, WebsiteSupportTopic } from '../services/supportService';
import { AppError } from '../utils/errors';

/** Public, unauthenticated endpoints used by the marketing website (website/). */
const router = Router();

router.get('/release', (_req, res, next) => {
  if (!env.APP_RELEASE_DOWNLOAD_URL) {
    next(new AppError('No Android release has been published yet.', 404, 'RELEASE_NOT_PUBLISHED'));
    return;
  }
  res.json({
    success: true,
    data: {
      version: env.APP_RELEASE_VERSION || undefined,
      downloadUrl: env.APP_RELEASE_DOWNLOAD_URL,
      fileSize: env.APP_RELEASE_FILE_SIZE || undefined,
      releaseDate: env.APP_RELEASE_DATE || undefined,
      minAndroidVersion: env.APP_RELEASE_MIN_ANDROID || undefined,
      checksum: env.APP_RELEASE_CHECKSUM || undefined,
    },
  });
});

router.post(
  '/support-requests',
  supportRequestRateLimiter,
  validateBody(websiteSupportRequestSchema),
  async (req, res, next) => {
    try {
      const body = req.body as { name: string; email: string; topic: WebsiteSupportTopic; message: string };
      const data = await createWebsiteSupportRequest(body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
