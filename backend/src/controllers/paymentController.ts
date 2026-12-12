import { NextFunction, Request, Response } from 'express';
import * as paymentService from '../services/paymentService';

export async function createOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as {
      planCode: 'monthly_199' | 'yearly_1999';
      explicitConsent: boolean;
      idempotencyKey?: string;
    };
    const data = await paymentService.createPaymentOrder(req.user!.id, body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function verifyPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    };
    const data = await paymentService.verifyAndCapturePayment(req.user!.id, body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function recordFailure(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { razorpayOrderId: string; reason: string };
    const data = await paymentService.recordPaymentFailure(
      req.user!.id,
      body.razorpayOrderId,
      body.reason
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getPaymentHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawPage = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 20;
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.trunc(rawLimit), 100) : 20;
    const data = await paymentService.getDriverPaymentHistory(req.user!.id, page, limit);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getOrderStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orderId = String(req.params.orderId ?? '').trim();
    const data = await paymentService.getPaymentOrderStatus(req.user!.id, orderId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
