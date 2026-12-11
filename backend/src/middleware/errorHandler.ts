import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload.',
        details: err.flatten().fieldErrors,
      },
    });
    return;
  }

  const pgErr = err as { code?: string; message?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: 'A conflicting record already exists.',
      },
    });
    return;
  }
  if (pgErr?.code === '22P02') {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_IDENTIFIER',
        message: 'Invalid identifier format.',
      },
    });
    return;
  }

  logger.error('Unhandled request error', {
    method: req.method,
    path: req.path,
    message: err instanceof Error ? err.message : String(err),
  });

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message:
        env.NODE_ENV === 'production'
          ? 'An unexpected server error occurred.'
          : err instanceof Error
            ? err.message
            : 'Internal server error',
    },
  });
}
