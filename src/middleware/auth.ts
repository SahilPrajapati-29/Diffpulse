import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

async function syncUserProfile(decoded: DecodedIdToken) {
  try {
    await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email: decoded.email ?? '',
        displayName: typeof decoded.name === 'string' ? decoded.name : null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: decoded.email ?? '',
          displayName: typeof decoded.name === 'string' ? decoded.name : null,
        },
      });
  } catch (error) {
    console.error('Failed to sync authenticated user profile:', error);
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Sign in with Google to access this resource.',
      },
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    await syncUserProfile(decoded);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Your session expired or is invalid. Please sign in again.',
      },
    });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      req.user = decoded;
      await syncUserProfile(decoded);
    } catch {
      // Public route: treat invalid optional token as anonymous
    }
  }
  next();
};
