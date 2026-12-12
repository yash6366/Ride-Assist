import { NextFunction, Request, Response } from 'express';
import * as paymentService from '../services/paymentService';
import * as subscriptionService from '../services/subscriptionService';

export async function getWebsitePlans(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const plans = await subscriptionService.listSubscriptionPlans();
    const paidPlans = plans.filter((p) => p.billingCycle === 'monthly' || p.billingCycle === 'yearly');
    res.json({ success: true, data: paidPlans });
  } catch (err) {
    next(err);
  }
}

export async function createWebsiteOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as {
      planCode: 'monthly_199' | 'yearly_1999';
      customerName?: string;
      customerEmail?: string;
      customerPhone?: string;
      idempotencyKey?: string;
    };
    const data = await paymentService.createWebsitePaymentOrder(body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function verifyWebsitePayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    };
    const data = await paymentService.verifyWebsitePaymentAndIssueCoupon(body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function recordWebsiteFailure(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { razorpayOrderId: string; reason: string };
    const data = await paymentService.recordWebsitePaymentFailure(
      body.razorpayOrderId,
      body.reason,
      req.get('x-order-access-token') ?? null
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getWebsiteOrderStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orderId = String(req.params.orderId ?? '');
    const data = await paymentService.getWebsitePaymentOrderStatus(orderId, req.get('x-order-access-token') ?? null);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
