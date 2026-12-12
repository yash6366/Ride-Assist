import { NextFunction, Request, Response } from 'express';
import {
  AuthoritativeSubscription,
  getAuthoritativeSubscription,
} from '../services/subscriptionService';
import { AppError } from '../utils/errors';

declare global {
  namespace Express {
    interface Request {
      subscription?: AuthoritativeSubscription;
    }
  }
}

export async function requireActiveSubscription(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
    }
    const sub = await getAuthoritativeSubscription(req.user.id);
    req.subscription = sub;

    if (!sub.hasAccess) {
      throw new AppError(
        'An active trial or paid subscription is required to access this feature.',
        403,
        'SUBSCRIPTION_REQUIRED',
        {
          subscriptionStatus: sub.status,
          planCode: sub.planCode,
          expiresAt: sub.expiresAt,
        }
      );
    }

    next();
  } catch (err) {
    next(err);
  }
}

export async function requireActiveSubscriptionForPremiumPreferences(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = (req.body ?? {}) as {
      assistantActive?: boolean;
      floatingOverlayEnabled?: boolean;
      minimumFareInr?: number;
      maximumFareInr?: number | null;
      fareComparisonMethod?: string;
      notificationDelaySeconds?: number;
      locationFilterEnabled?: boolean;
      fromLocation?: string | null;
      toLocation?: string | null;
      minimumFarePerKmInr?: number | null;
      maxDistanceKm?: number | null;
      maxPickupDistanceKm?: number | null;
      minTripDistanceKm?: number | null;
      minEarningsPerHourInr?: number | null;
      preferredRideCategories?: unknown;
      autoAcceptEnabled?: boolean;
      maxDurationMin?: number | null;
      minimumOpportunityScore?: number;
      scoringWeights?: unknown;
      filterConfigured?: boolean;
    };

    const requestsPremium =
      body.assistantActive === true ||
      body.floatingOverlayEnabled === true ||
      body.minimumFareInr !== undefined ||
      body.maximumFareInr !== undefined ||
      body.fareComparisonMethod !== undefined ||
      body.notificationDelaySeconds !== undefined ||
      body.locationFilterEnabled !== undefined ||
      body.fromLocation !== undefined ||
      body.toLocation !== undefined ||
      body.minimumFarePerKmInr !== undefined ||
      body.maxDistanceKm !== undefined ||
      body.maxPickupDistanceKm !== undefined ||
      body.minTripDistanceKm !== undefined ||
      body.minEarningsPerHourInr !== undefined ||
      body.preferredRideCategories !== undefined ||
      body.autoAcceptEnabled === true ||
      body.maxDurationMin !== undefined ||
      body.minimumOpportunityScore !== undefined ||
      body.scoringWeights !== undefined ||
      body.filterConfigured === true;

    if (!requestsPremium) {
      next();
      return;
    }

    await requireActiveSubscription(req, _res, next);
  } catch (err) {
    next(err);
  }
}
