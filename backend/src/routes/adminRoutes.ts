import { Router } from 'express';
import * as adminController from '../controllers/adminController';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';
import {
  adminCreateAdminUserSchema,
  adminRefundSchema,
  adminRespondTicketSchema,
  adminRevokeCouponSchema,
  adminTestCouponSchema,
  adminToggleAdminUserSchema,
  adminToggleDriverSchema,
  adminUpdatePlatformSchema,
  adminUpdateSubscriptionSchema,
} from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth, requireRole('admin', 'super_admin'));

router.get('/overview', adminController.getOverview);

router.get('/drivers', adminController.listDrivers);
router.get('/drivers/:userId', adminController.getDriverDetail);
router.patch(
  '/drivers/:userId/status',
  validateBody(adminToggleDriverSchema),
  adminController.toggleDriverStatus
);

router.get('/subscriptions', adminController.listSubscriptions);
router.patch(
  '/subscriptions/:subscriptionId',
  validateBody(adminUpdateSubscriptionSchema),
  adminController.updateSubscription
);

router.get('/payments', adminController.listPayments);
router.get('/payments/:transactionId', adminController.getPaymentDetail);
router.post(
  '/payments/:transactionId/refund',
  requireRole('super_admin'),
  validateBody(adminRefundSchema),
  adminController.refundPayment
);

router.get('/ride-activity', adminController.listRideActivity);
router.get('/diagnostics', adminController.getSmartDiagnostics);

router.get('/platforms', adminController.listPlatforms);
router.patch(
  '/platforms/:platformId',
  validateBody(adminUpdatePlatformSchema),
  adminController.updatePlatform
);

router.get('/support-tickets', adminController.listSupportTickets);
router.patch(
  '/support-tickets/:ticketId',
  validateBody(adminRespondTicketSchema),
  adminController.respondSupportTicket
);

// Super-admin-only admin account management
router.get('/admin-users', requireRole('super_admin'), adminController.listAdminUsers);
router.post(
  '/admin-users',
  requireRole('super_admin'),
  validateBody(adminCreateAdminUserSchema),
  adminController.createAdminUser
);
router.patch(
  '/admin-users/:adminId/status',
  requireRole('super_admin'),
  validateBody(adminToggleAdminUserSchema),
  adminController.toggleAdminUserStatus
);
router.get('/audit-logs', requireRole('super_admin'), adminController.listAuditLogs);

// Subscription Coupon management
router.get('/coupons', adminController.listCoupons);
router.post(
  '/coupons/test',
  requireRole('super_admin'),
  validateBody(adminTestCouponSchema),
  adminController.generateTestCoupon
);
router.get('/coupons/:couponId', adminController.getCouponDetail);
router.post('/coupons/:couponId/reveal', requireRole('super_admin'), adminController.revealCouponCode);
router.post(
  '/coupons/:couponId/resend-whatsapp',
  requireRole('super_admin'),
  adminController.resendCouponWhatsapp
);
router.post(
  '/coupons/:couponId/revoke',
  requireRole('super_admin'),
  validateBody(adminRevokeCouponSchema),
  adminController.revokeCoupon
);

export default router;
