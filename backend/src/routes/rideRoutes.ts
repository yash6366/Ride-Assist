import { Router } from 'express';
import * as rideController from '../controllers/rideController';
import { requireAuth } from '../middleware/auth';
import {
  requireActiveSubscription,
  requireActiveSubscriptionForPremiumPreferences,
} from '../middleware/subscription';
import { validateBody } from '../middleware/validate';
import {
  ingestRideBatchSchema,
  ingestRideNotificationSchema,
  opportunityDecisionSchema,
  recordDeliveryDiagnosticSchema,
  snoozeAlertsSchema,
  updatePlatformPreferenceSchema,
  updateRideActivityStatusSchema,
  updateRidePreferencesSchema,
} from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth);

// Reading preferences & platforms is always allowed so drivers can view settings/upgrade
router.get('/preferences', rideController.getPreferences);
router.patch(
  '/preferences',
  validateBody(updateRidePreferencesSchema),
  requireActiveSubscriptionForPremiumPreferences,
  rideController.updatePreferences
);

router.get('/platforms', rideController.listPlatforms);
router.get('/platforms/capabilities', rideController.getPlatformCapabilities);
router.patch(
  '/platforms/:platformId',
  requireActiveSubscription,
  validateBody(updatePlatformPreferenceSchema),
  rideController.updatePlatformPreference
);

// Premium ride filtering, history & analytics require authoritative active subscription
router.post(
  '/notifications',
  requireActiveSubscription,
  validateBody(ingestRideNotificationSchema),
  rideController.ingestNotification
);
router.post(
  '/notifications/batch',
  requireActiveSubscription,
  validateBody(ingestRideBatchSchema),
  rideController.ingestNotificationBatch
);
router.get('/activity', requireActiveSubscription, rideController.getActivity);
router.patch(
  '/activity/:activityId',
  requireActiveSubscription,
  validateBody(updateRideActivityStatusSchema),
  rideController.updateActivityStatus
);
router.get('/analytics', requireActiveSubscription, rideController.getAnalytics);
router.get('/opportunities', requireActiveSubscription, rideController.listOpportunities);
router.get('/opportunities/analytics', requireActiveSubscription, rideController.getOpportunityAnalytics);
router.get('/opportunities/:opportunityId', requireActiveSubscription, rideController.getOpportunityDetail);
router.get('/opportunities/:opportunityId/similar', requireActiveSubscription, rideController.getSimilarOpportunities);
router.post(
  '/opportunities/:opportunityId/decision',
  requireActiveSubscription,
  validateBody(opportunityDecisionSchema),
  rideController.applyOpportunityDecision
);
router.post(
  '/alerts/snooze',
  requireActiveSubscription,
  validateBody(snoozeAlertsSchema),
  rideController.snoozeAlerts
);
router.post(
  '/alerts/delivery-log',
  requireActiveSubscription,
  validateBody(recordDeliveryDiagnosticSchema),
  rideController.recordDeliveryDiagnostic
);
router.get('/diagnostics', rideController.getDiagnostics);
router.get('/diagnostics/export', rideController.exportOperationalDiagnostics);

export default router;
