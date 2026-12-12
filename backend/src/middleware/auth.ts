import { NextFunction, Request, Response } from 'express';
import { query } from '../config/database';
import { runWithDbContext } from '../config/requestContext';
import { AppError } from '../utils/errors';
import { UserRole, verifyAccessToken } from '../utils/jwt';

export interface RequestUser {
  id: string;
  sessionId: string;
  phoneNumber: string;
  email: string | null;
  role: UserRole;
  isGuest: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
      rawBody?: Buffer;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication token is required.', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('Authentication token is empty.', 401, 'UNAUTHORIZED');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError('Session expired or invalid access token.', 401, 'INVALID_TOKEN');
    }

    // Stateful verification: ensure session is active and user is not deleted or suspended
    const sessionRes = await query<{
      session_id: string;
      revoked_at: Date | null;
      expires_at: Date;
      user_id: string;
      phone_number: string;
      email: string | null;
      role: UserRole;
      is_guest: boolean;
      is_active: boolean;
      deleted_at: Date | null;
    }>(
      `SELECT s.id AS session_id, s.revoked_at, s.expires_at,
              u.id AS user_id, u.phone_number, u.email, u.role, u.is_guest, u.is_active, u.deleted_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2
       LIMIT 1`,
      [payload.sid, payload.sub],
      { role: 'system_auth' }
    );

    const row = sessionRes.rows[0];
    if (!row) {
      throw new AppError('Session not found. Please sign in again.', 401, 'SESSION_NOT_FOUND');
    }
    if (row.deleted_at) {
      throw new AppError('This account has been deleted.', 401, 'ACCOUNT_DELETED');
    }
    if (!row.is_active) {
      throw new AppError('This account has been suspended. Contact support.', 403, 'ACCOUNT_SUSPENDED');
    }
    if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AppError('Session has been revoked or expired. Please sign in again.', 401, 'SESSION_REVOKED');
    }

    req.user = {
      id: row.user_id,
      sessionId: row.session_id,
      phoneNumber: row.phone_number,
      email: row.email,
      role: row.role,
      isGuest: Boolean(row.is_guest),
    };

    runWithDbContext({ userId: row.user_id, role: row.role }, () => next());
  } catch (err) {
    next(err);
  }
}
