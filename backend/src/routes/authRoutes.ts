import { Router } from 'express';
import * as authController from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { authRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import {
  adminChangePasswordSchema,
  adminLoginSchema,
  driverChangePinSchema,
  driverPinLoginSchema,
  driverPinRegisterSchema,
  driverProfileSchema,
  fcmTokenSchema,
  guestLoginSchema,
  logoutSchema,
  refreshSessionSchema,
} from '../models/authSchemas';

const router = Router();

// Public 4-digit PIN authentication routes (OTP removed)
router.post('/register', authRateLimiter, validateBody(driverPinRegisterSchema), authController.registerWithPin);
router.post('/login', authRateLimiter, validateBody(driverPinLoginSchema), authController.loginWithPin);
router.post('/guest', authRateLimiter, validateBody(guestLoginSchema), authController.guestLogin);
router.post('/refresh', authRateLimiter, validateBody(refreshSessionSchema), authController.refreshSession);
router.post('/admin-login', authRateLimiter, validateBody(adminLoginSchema), authController.adminLogin);

// Authenticated driver/user routes
router.get('/me', requireAuth, authController.getMe);
router.put('/profile', requireAuth, validateBody(driverProfileSchema), authController.upsertProfile);
router.post('/change-pin', requireAuth, requireRole('driver'), validateBody(driverChangePinSchema), authController.changeDriverPin);
router.post('/fcm-token', requireAuth, validateBody(fcmTokenSchema), authController.updateFcmToken);
router.post('/logout', requireAuth, validateBody(logoutSchema), authController.logout);
router.post('/logout-all', requireAuth, authController.logoutAll);
router.delete('/account', requireAuth, requireRole('driver'), authController.deleteAccount);
router.get('/sessions', requireAuth, authController.listSessions);

// RBAC verification & password endpoints for admin sessions
router.get('/admin/me', requireAuth, requireRole('admin', 'super_admin'), authController.adminAuthPing);
router.post(
  '/admin/change-password',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(adminChangePasswordSchema),
  authController.changeAdminPassword
);

export default router;
