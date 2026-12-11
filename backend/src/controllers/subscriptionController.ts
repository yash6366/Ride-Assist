import { NextFunction, Request, Response } from 'express';
import * as couponService from '../services/couponService';
import * as subscriptionService from '../services/subscriptionService';

export async function getPlans(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await subscriptionService.listSubscriptionPlans();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getCurrentSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await subscriptionService.getAuthoritativeSubscription(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getSubscriptionHistory(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await subscriptionService.getDriverSubscriptionHistory(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function cancelSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = (req.body ?? {}) as { reason?: string };
    const data = await subscriptionService.cancelUserSubscription(req.user!.id, body.reason);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function redeemCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { couponCode } = req.body as { couponCode: string };
    const result = await couponService.redeemCouponForUser(req.user!.id, couponCode);
    res.json({
      success: true,
      message: result.message,
      subscription: result.subscription,
      data: result.authoritativeSubscription,
    });
  } catch (err) {
    next(err);
  }
}
