import { NextFunction, Request, Response } from 'express';
import * as rideService from '../services/rideService';

export async function getPreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getRidePreferences(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.updateRidePreferences(req.user!.id, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPlatforms(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.listPlatformsForDriver(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatformPreference(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await rideService.updatePlatformPreference(
      req.user!.id,
      String(req.params.platformId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function ingestNotification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.ingestRideNotification(req.user!.id, req.body);
    res.status(data.accepted ? 201 : 200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function ingestNotificationBatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as { notifications: rideService.IngestRideNotificationInput[] };
    const data = await rideService.ingestRideNotificationBatch(req.user!.id, body.notifications);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawPage = typeof req.query.page === 'string' ? Number(req.query.page) : undefined;
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    const data = await rideService.listRideActivity(req.user!.id, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      page: rawPage !== undefined && Number.isFinite(rawPage) ? Math.trunc(rawPage) : undefined,
      limit: rawLimit !== undefined && Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateActivityStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as { status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed' };
    const data = await rideService.updateRideActivityStatus(
      req.user!.id,
      String(req.params.activityId),
      body.status
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getDriverAnalytics(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listOpportunities(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawPage = typeof req.query.page === 'string' ? Number(req.query.page) : undefined;
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    const data = await rideService.listRideOpportunities(req.user!.id, {
      platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
      classification: typeof req.query.classification === 'string' ? req.query.classification : undefined,
      driverStatus: typeof req.query.driverStatus === 'string' ? req.query.driverStatus : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      minFare: typeof req.query.minFare === 'string' ? Number(req.query.minFare) : undefined,
      maxFare: typeof req.query.maxFare === 'string' ? Number(req.query.maxFare) : undefined,
      minScore: typeof req.query.minScore === 'string' ? Number(req.query.minScore) : undefined,
      maxScore: typeof req.query.maxScore === 'string' ? Number(req.query.maxScore) : undefined,
      sortBy: req.query.sortBy === 'score' ? 'score' : 'detected_at',
      page: rawPage !== undefined && Number.isFinite(rawPage) ? Math.trunc(rawPage) : undefined,
      limit: rawLimit !== undefined && Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getOpportunityDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getRideOpportunityDetail(req.user!.id, String(req.params.opportunityId));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getOpportunityAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getOpportunityAnalytics(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getDiagnostics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getDriverSmartDiagnostics(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function applyOpportunityDecision(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.applyOpportunityDecision(
      req.user!.id,
      String(req.params.opportunityId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getSimilarOpportunities(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getSimilarOpportunities(
      req.user!.id,
      String(req.params.opportunityId)
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function snoozeAlerts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { minutes: number };
    const data = await rideService.snoozeDriverAlerts(req.user!.id, body.minutes);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function recordDeliveryDiagnostic(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.recordNotificationDelivery(req.user!.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getPlatformCapabilities(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getPlatformHealthOverview();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportOperationalDiagnostics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getOperationalDiagnosticsExport(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
