import { Router } from 'express';
import * as websitePaymentController from '../controllers/websitePaymentController';
import { paymentRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import {
  createWebsiteOrderSchema,
  verifyWebsitePaymentSchema,
  websitePaymentFailureSchema,
} from '../models/phase2Schemas';

const router = Router();

router.get('/plans', websitePaymentController.getWebsitePlans);
router.post(
  '/create-order',
  paymentRateLimiter,
  validateBody(createWebsiteOrderSchema),
  websitePaymentController.createWebsiteOrder
);
router.post(
  '/verify',
  paymentRateLimiter,
  validateBody(verifyWebsitePaymentSchema),
  websitePaymentController.verifyWebsitePayment
);
router.post(
  '/failure',
  paymentRateLimiter,
  validateBody(websitePaymentFailureSchema),
  websitePaymentController.recordWebsiteFailure
);
router.get(
  '/orders/:orderId/status',
  paymentRateLimiter,
  websitePaymentController.getWebsiteOrderStatus
);

export default router;
