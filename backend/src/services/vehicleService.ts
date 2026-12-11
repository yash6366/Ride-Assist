import { query, withTransaction } from '../config/database';
import { AppError } from '../utils/errors';

export type DriverVehicleType =
  | 'auto'
  | 'bike'
  | 'cab_mini'
  | 'cab_sedan'
  | 'cab_suv'
  | 'ev'
  | 'other';

export type DriverVehicleStatus = 'active' | 'inactive' | 'maintenance';

export interface DriverVehicleRecord {
  id: string;
  registrationNumber: string;
  vehicleType: DriverVehicleType;
  vehicleModel: string;
  status: DriverVehicleStatus;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

function normalizeRegistration(raw: string): string {
  return raw.replace(/[\s\-]+/g, '').toUpperCase();
}

function mapVehicleRow(r: {
  id: string;
  registration_number: string;
  vehicle_type: DriverVehicleType;
  vehicle_model: string;
  status: DriverVehicleStatus;
  is_primary: boolean;
  created_at: Date;
  updated_at: Date;
}): DriverVehicleRecord {
  return {
    id: r.id,
    registrationNumber: r.registration_number,
    vehicleType: r.vehicle_type,
    vehicleModel: r.vehicle_model,
    status: r.status,
    isPrimary: Boolean(r.is_primary),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function listDriverVehicles(userId: string): Promise<DriverVehicleRecord[]> {
  const res = await query<{
    id: string;
    registration_number: string;
    vehicle_type: DriverVehicleType;
    vehicle_model: string;
    status: DriverVehicleStatus;
    is_primary: boolean;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, registration_number, vehicle_type, vehicle_model, status, is_primary, created_at, updated_at
     FROM driver_vehicles
     WHERE user_id = $1
     ORDER BY is_primary DESC, created_at DESC`,
    [userId]
  );

  return res.rows.map(mapVehicleRow);
}

export async function createDriverVehicle(
  userId: string,
  input: {
    registrationNumber: string;
    vehicleType: DriverVehicleType;
    vehicleModel: string;
    status?: DriverVehicleStatus;
    isPrimary?: boolean;
  }
): Promise<DriverVehicleRecord> {
  const normalizedReg = normalizeRegistration(input.registrationNumber);

  return withTransaction(async (client) => {
    const dup = await client.query<{ id: string }>(
      `SELECT id FROM driver_vehicles WHERE user_id = $1 AND registration_number = $2 LIMIT 1`,
      [userId, normalizedReg]
    );
    if (dup.rows.length > 0) {
      throw new AppError(
        `Vehicle ${normalizedReg} is already registered on your profile.`,
        409,
        'VEHICLE_ALREADY_EXISTS'
      );
    }

    const existingCount = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM driver_vehicles WHERE user_id = $1`,
      [userId]
    );
    const shouldBePrimary = Boolean(input.isPrimary) || Number(existingCount.rows[0]?.count ?? 0) === 0;

    if (shouldBePrimary) {
      await client.query(
        `UPDATE driver_vehicles SET is_primary = FALSE, updated_at = NOW() WHERE user_id = $1`,
        [userId]
      );
    }

    const inserted = await client.query<{
      id: string;
      registration_number: string;
      vehicle_type: DriverVehicleType;
      vehicle_model: string;
      status: DriverVehicleStatus;
      is_primary: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `INSERT INTO driver_vehicles (user_id, registration_number, vehicle_type, vehicle_model, status, is_primary)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, registration_number, vehicle_type, vehicle_model, status, is_primary, created_at, updated_at`,
      [
        userId,
        normalizedReg,
        input.vehicleType,
        input.vehicleModel.trim(),
        input.status ?? 'active',
        shouldBePrimary,
      ]
    );

    return mapVehicleRow(inserted.rows[0]);
  }, { userId, role: 'driver' });
}

export async function updateDriverVehicle(
  userId: string,
  vehicleId: string,
  input: {
    registrationNumber?: string;
    vehicleType?: DriverVehicleType;
    vehicleModel?: string;
    status?: DriverVehicleStatus;
    isPrimary?: boolean;
  }
): Promise<DriverVehicleRecord> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      registration_number: string;
      vehicle_type: DriverVehicleType;
      vehicle_model: string;
      status: DriverVehicleStatus;
      is_primary: boolean;
    }>(
      `SELECT id, registration_number, vehicle_type, vehicle_model, status, is_primary
       FROM driver_vehicles
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [vehicleId, userId]
    );

    const cur = existingRes.rows[0];
    if (!cur) {
      throw new AppError('Vehicle not found on your profile.', 404, 'VEHICLE_NOT_FOUND');
    }

    const nextReg = input.registrationNumber
      ? normalizeRegistration(input.registrationNumber)
      : cur.registration_number;

    if (nextReg !== cur.registration_number) {
      const dup = await client.query<{ id: string }>(
        `SELECT id FROM driver_vehicles WHERE user_id = $1 AND registration_number = $2 AND id <> $3 LIMIT 1`,
        [userId, nextReg, vehicleId]
      );
      if (dup.rows.length > 0) {
        throw new AppError(
          `Vehicle ${nextReg} is already registered on your profile.`,
          409,
          'VEHICLE_ALREADY_EXISTS'
        );
      }
    }

    if (input.isPrimary === true) {
      await client.query(
        `UPDATE driver_vehicles SET is_primary = FALSE, updated_at = NOW() WHERE user_id = $1 AND id <> $2`,
        [userId, vehicleId]
      );
    }

    const updated = await client.query<{
      id: string;
      registration_number: string;
      vehicle_type: DriverVehicleType;
      vehicle_model: string;
      status: DriverVehicleStatus;
      is_primary: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `UPDATE driver_vehicles
       SET registration_number = $1,
           vehicle_type = $2,
           vehicle_model = $3,
           status = $4,
           is_primary = $5,
           updated_at = NOW()
       WHERE id = $6 AND user_id = $7
       RETURNING id, registration_number, vehicle_type, vehicle_model, status, is_primary, created_at, updated_at`,
      [
        nextReg,
        input.vehicleType ?? cur.vehicle_type,
        input.vehicleModel ? input.vehicleModel.trim() : cur.vehicle_model,
        input.status ?? cur.status,
        input.isPrimary !== undefined ? input.isPrimary : cur.is_primary,
        vehicleId,
        userId,
      ]
    );

    return mapVehicleRow(updated.rows[0]);
  }, { userId, role: 'driver' });
}

export async function deleteDriverVehicle(
  userId: string,
  vehicleId: string
): Promise<{ deleted: boolean; id: string }> {
  const res = await query<{ id: string }>(
    `DELETE FROM driver_vehicles
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [vehicleId, userId]
  );

  if (res.rows.length === 0) {
    throw new AppError('Vehicle not found on your profile.', 404, 'VEHICLE_NOT_FOUND');
  }

  return { deleted: true, id: res.rows[0].id };
}
