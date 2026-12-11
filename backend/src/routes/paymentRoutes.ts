import { Router } from 'express';
import * as paymentController from '../controllers/paymentController';
import { requireAuth } from '../middleware/auth';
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
  paymentRateLimiter,
  validateBody(createPaymentOrderSchema),
  paymentController.createOrder
);
router.post(
  '/verify',
  paymentRateLimiter,
  validateBody(verifyPaymentSchema),
  paymentController.verifyPayment
);
router.post(
  '/failure',
  paymentRateLimiter,
  validateBody(recordPaymentFailureSchema),
  paymentController.recordFailure
);
router.get('/history', paymentController.getPaymentHistory);
router.get('/orders/:orderId/status', paymentController.getOrderStatus);

export default router;
