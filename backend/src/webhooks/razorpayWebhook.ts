import { NextFunction, Request, Response } from 'express';
import { handleRazorpayWebhook } from '../services/paymentService';

export async function razorpayWebhookHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const sigHeader = req.headers['x-razorpay-signature'];
    const eventIdHeader = req.headers['x-razorpay-event-id'];
    const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    const eventId = Array.isArray(eventIdHeader) ? eventIdHeader[0] : eventIdHeader;
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

    const result = await handleRazorpayWebhook(rawBody, signature, eventId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
