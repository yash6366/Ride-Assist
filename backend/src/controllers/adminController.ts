import { NextFunction, Request, Response } from 'express';
import * as adminService from '../services/adminService';
import * as couponService from '../services/couponService';
import * as couponDeliveryService from '../services/couponDeliveryService';
import * as paymentService from '../services/paymentService';
import * as supportService from '../services/supportService';

export async function getOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.getAdminOverview();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listDrivers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listDriversForAdmin({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      vehicleType: typeof req.query.vehicleType === 'string' ? req.query.vehicleType : undefined,
      subscriptionStatus:
        typeof req.query.subscriptionStatus === 'string' ? req.query.subscriptionStatus : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getDriverDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.getDriverDetailForAdmin(String(req.params.userId));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleDriverStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { isActive: boolean };
    const data = await adminService.setDriverActiveStatus(String(req.params.userId), body.isActive);
    await adminService.recordAdminAuditLog({
      actorAdminId: req.user!.id,
      action: body.isActive ? 'driver.reactivated' : 'driver.suspended',
      targetType: 'driver',
      targetId: String(req.params.userId),
      details: { isActive: body.isActive },
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listSubscriptions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listSubscriptionsForAdmin({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      planCode: typeof req.query.planCode === 'string' ? req.query.planCode : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.updateSubscriptionByAdmin(
      String(req.params.subscriptionId),
      req.body
    );
    await adminService.recordAdminAuditLog({
      actorAdminId: req.user!.id,
      action: 'subscription.updated',
      targetType: 'user_subscription',
      targetId: String(req.params.subscriptionId),
      details: req.body as Record<string, unknown>,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPayments(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listPaymentsForAdmin({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getPaymentDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.getPaymentDetailForAdmin(String(req.params.transactionId));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function refundPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { amountPaise?: number; reason: string; idempotencyKey?: string };
    const data = await paymentService.initiateAdminRefund(
      String(req.params.transactionId),
      body.amountPaise,
      body.reason,
      req.user!.id,
      body.idempotencyKey
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listRideActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listRideActivityForAdmin({
      platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      eligibility: typeof req.query.eligibility === 'string' ? req.query.eligibility : undefined,
      driverId: typeof req.query.driverId === 'string' ? req.query.driverId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getSmartDiagnostics(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.getSmartDetectionDiagnosticsForAdmin();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPlatforms(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listPlatformsForAdmin();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatform(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.updatePlatformByAdmin(String(req.params.platformId), req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listSupportTickets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await supportService.listAllSupportTicketsForAdmin(status);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function respondSupportTicket(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await supportService.respondToSupportTicket(
      String(req.params.ticketId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listAdminUsers(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listAdminUsers();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createAdminUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.createAdminUser(req.body);
    await adminService.recordAdminAuditLog({
      actorAdminId: req.user!.id,
      action: 'admin_user.created',
      targetType: 'admin_user',
      targetId: data.id,
      details: { email: data.email, role: data.role },
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleAdminUserStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as { isActive: boolean };
    const data = await adminService.setAdminUserStatus(
      String(req.params.adminId),
      req.user!.id,
      body.isActive
    );
    await adminService.recordAdminAuditLog({
      actorAdminId: req.user!.id,
      action: body.isActive ? 'admin_user.reactivated' : 'admin_user.suspended',
      targetType: 'admin_user',
      targetId: String(req.params.adminId),
      details: { isActive: body.isActive },
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
    const data = await adminService.listAdminAuditLogs(limit);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listCoupons(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? (req.query.status as couponService.CouponStatus) : undefined;
    const planCode =
      req.query.planCode === 'monthly_199' || req.query.planCode === 'yearly_1999'
        ? req.query.planCode
        : undefined;
    const data = await couponService.listAdminCoupons(
      {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 25,
        status,
        planCode,
        paymentId: typeof req.query.paymentId === 'string' ? req.query.paymentId : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      },
      req.user!.role as 'admin' | 'super_admin'
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getCouponDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await couponService.getAdminCouponDetail(
      String(req.params.couponId),
      req.user!.id,
      req.user!.role as 'admin' | 'super_admin'
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function revealCouponCode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await couponService.revealAdminCouponCode(
      String(req.params.couponId),
      req.user!.id,
      req.ip
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function revokeCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { reason } = req.body as { reason: string };
    const data = await couponService.revokeAdminCoupon(
      String(req.params.couponId),
      req.user!.id,
      reason,
      req.ip
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function generateTestCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { planCode: 'monthly_199' | 'yearly_1999'; validityHours?: number; note?: string };
    const data = await couponService.issueAdminTestCoupon({ adminId: req.user!.id, ...body });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resendCouponWhatsapp(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const couponId = String(req.params.couponId);
    const result = await couponDeliveryService.resendCouponToBuyer(couponId);
    await adminService.recordAdminAuditLog({
      actorAdminId: req.user!.id,
      action: 'coupon.whatsapp_resent',
      targetType: 'subscription_coupon',
      targetId: couponId,
      details: { status: result.status, provider: result.provider, error: result.error ?? null },
      ipAddress: req.ip,
    });
    res.json({ success: true, data: { couponId, ...result } });
  } catch (err) {
    next(err);
  }
}
