import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { UserRole } from '../utils/jwt';

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError('You do not have permission to access this resource.', 403, 'FORBIDDEN'));
      return;
    }
    next();
  };
}

export function requireRegisteredDriver(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    return;
  }
  if (req.user.isGuest) {
    next(
      new AppError(
        'Guest accounts cannot perform this action. Please register with a mobile number and 4-digit PIN.',
        403,
        'GUEST_ACCOUNT_RESTRICTED'
      )
    );
    return;
  }
  next();
}
