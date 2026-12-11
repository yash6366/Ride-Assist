import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export type UserRole = 'driver' | 'admin' | 'super_admin';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  phoneNumber: string;
  role: UserRole;
  tokenType: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  role: UserRole;
  tokenType: 'refresh';
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'tokenType'>): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, tokenType: 'access' }, env.JWT_ACCESS_SECRET, options);
}

export function signRefreshToken(payload: Omit<RefreshTokenPayload, 'tokenType'>): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: env.JWT_REFRESH_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, tokenType: 'refresh' }, env.JWT_REFRESH_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
  }) as AccessTokenPayload;
  if (decoded.tokenType !== 'access' || !decoded.sub || !decoded.sid) {
    throw new Error('Invalid access token claims');
  }
  return decoded;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ['HS256'],
  }) as RefreshTokenPayload;
  if (decoded.tokenType !== 'refresh' || !decoded.sub || !decoded.sid) {
    throw new Error('Invalid refresh token claims');
  }
  return decoded;
}
