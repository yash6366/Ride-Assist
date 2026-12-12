import { Router } from 'express';
import * as paymentController from '../controllers/paymentController';
import { requireAuth } from '../middleware/auth';
import { requireRegisteredDriver } from '../middleware/rbac';
import { paymentRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import {
  createPaymentOrderSchema,
  recordPaymentFailureSchema,
  verifyPaymentSchema,
} from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth);

router.post(
  '/create-order',
  requireRegisteredDriver,
  paymentRateLimiter,
  validateBody(createPaymentOrderSchema),
  paymentController.createOrder
);
router.post(
  '/verify',
  requireRegisteredDriver,
  paymentRateLimiter,
  validateBody(verifyPaymentSchema),
  paymentController.verifyPayment
);
router.post(
  '/failure',
  requireRegisteredDriver,
  paymentRateLimiter,
  validateBody(recordPaymentFailureSchema),
  paymentController.recordFailure
);
router.get('/history', paymentController.getPaymentHistory);
router.get('/orders/:orderId/status', paymentController.getOrderStatus);

export default router;
