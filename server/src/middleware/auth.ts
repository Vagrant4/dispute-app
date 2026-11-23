import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env, isProduction } from '../config/env.js';

export const authCookieName = 'claimproof_session';

export interface AuthUser {
  id: string;
  email: string;
  role: 'WORKER' | 'ADMIN_PLACEHOLDER' | 'ADMIN';
}

interface AuthTokenPayload extends jwt.JwtPayload {
  sub: string;
  email: string;
  role: AuthUser['role'];
}

export const defaultSessionDays = 7;
export const rememberedAdminSessionDays = 30;

export interface AuthSessionOptions {
  rememberMe?: boolean;
}

export function signAuthToken(user: AuthUser, options: AuthSessionOptions = {}): string {
  return jwt.sign(
    {
      email: user.email,
      role: user.role
    },
    env.jwtSecret,
    {
      subject: user.id,
      expiresIn: options.rememberMe ? '30d' : env.jwtExpiresIn
    }
  );
}

export function verifyAuthToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as AuthTokenPayload;
    if (!payload.sub || !payload.email || !payload.role) return null;

    return {
      id: payload.sub,
      email: payload.email,
      role: payload.role
    };
  } catch {
    return null;
  }
}

export function getAuthUserFromRequest(req: Request): AuthUser | null {
  const token = req.cookies?.[authCookieName];
  if (typeof token !== 'string' || token.length === 0) return null;
  return verifyAuthToken(token);
}

export function setAuthCookie(
  res: Response,
  user: AuthUser,
  options: AuthSessionOptions = {}
): void {
  const sessionDays = options.rememberMe ? rememberedAdminSessionDays : defaultSessionDays;
  res.cookie(authCookieName, signAuthToken(user, options), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: sessionDays * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(authCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/'
  });
}
