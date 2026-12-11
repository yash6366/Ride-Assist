import { NextFunction, Request, Response } from 'express';
import * as vehicleService from '../services/vehicleService';

export async function listVehicles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await vehicleService.listDriverVehicles(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createVehicle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await vehicleService.createDriverVehicle(req.user!.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateVehicle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await vehicleService.updateDriverVehicle(
      req.user!.id,
      String(req.params.vehicleId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteVehicle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await vehicleService.deleteDriverVehicle(
      req.user!.id,
      String(req.params.vehicleId)
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
