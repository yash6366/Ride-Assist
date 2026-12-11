import { NextFunction, Request, Response } from 'express';
import * as supportService from '../services/supportService';

export async function createTicket(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await supportService.createSupportTicket(req.user!.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listMyTickets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await supportService.listDriverSupportTickets(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getMyTicket(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await supportService.getDriverSupportTicket(
      req.user!.id,
      String(req.params.ticketId)
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
