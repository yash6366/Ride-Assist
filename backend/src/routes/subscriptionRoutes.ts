import { Router } from 'express';
import * as subscriptionController from '../controllers/subscriptionController';
import { requireAuth } from '../middleware/auth';
import { requireRegisteredDriver } from '../middleware/rbac';
import { couponRedemptionRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { cancelSubscriptionSchema, redeemCouponSchema } from '../models/phase2Schemas';

const router = Router();

router.get('/plans', subscriptionController.getPlans);

router.use(requireAuth);
router.get('/current', subscriptionController.getCurrentSubscription);
router.get('/history', subscriptionController.getSubscriptionHistory);
router.post('/cancel', requireRegisteredDriver, validateBody(cancelSubscriptionSchema), subscriptionController.cancelSubscription);
router.post(
  '/redeem-coupon',
  requireRegisteredDriver,
  couponRedemptionRateLimiter,
  validateBody(redeemCouponSchema),
  subscriptionController.redeemCoupon
);

export default router;
