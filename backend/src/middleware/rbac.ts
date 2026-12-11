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
