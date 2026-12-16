import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env';
import { query } from '../db/index';

export type UserRole = 'super_admin' | 'admin' | 'member' | 'editor';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  token_version?: number;
  must_change_password?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/**
 * Role Hierarchy — higher number = more permissions
 */
export const ROLE_HIERARCHY: Record<string, number> = {
  super_admin: 4,
  admin: 3,
  editor: 2,
  member: 1,
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verify JWT Access Token Middleware.
 * Accepts token from `Authorization: Bearer <token>` OR `req.cookies.accessToken`.
 * Pins HS256 algorithm and verifies live account status & token_version against DB.
 */
export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers['authorization'];
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
  const cookieToken =
    typeof req.cookies?.accessToken === 'string' && req.cookies.accessToken.trim() !== ''
      ? req.cookies.accessToken.trim()
      : undefined;

  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. No token provided.' });
  }

  let decoded: any;
  try {
    decoded = jwt.verify(token, ENV.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(403).json({ error: 'Invalid or expired authentication token.' });
  }

  if (
    !decoded ||
    typeof decoded !== 'object' ||
    typeof decoded.id !== 'string' ||
    typeof decoded.role !== 'string' ||
    !(decoded.role in ROLE_HIERARCHY)
  ) {
    return res.status(403).json({ error: 'Invalid or expired authentication token.' });
  }

  const shouldVerifyDb =
    process.env.NODE_ENV !== 'test' || process.env.ENFORCE_DB_AUTH_IN_TESTS === 'true';

  if (!shouldVerifyDb) {
    req.user = {
      id: decoded.id,
      name: decoded.name || '',
      email: decoded.email || '',
      role: decoded.role as UserRole,
      token_version: typeof decoded.token_version === 'number' ? decoded.token_version : 0,
    };
    return next();
  }

  if (!UUID_REGEX.test(decoded.id)) {
    return res.status(401).json({ error: 'Invalid user session identifier.' });
  }

  try {
    const result = await query(
      'SELECT id, name, email, role, is_active, token_version, must_change_password FROM users WHERE id = $1',
      [decoded.id]
    );

    if (result.rows.length === 0 || !result.rows[0].is_active) {
      return res.status(401).json({ error: 'Account is inactive or no longer exists.' });
    }

    const dbUser = result.rows[0];
    const tokenVersion = Number(decoded.token_version ?? 0);
    const dbTokenVersion = Number(dbUser.token_version ?? 0);

    if (tokenVersion !== dbTokenVersion) {
      return res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
    }

    req.user = {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role as UserRole,
      token_version: dbTokenVersion,
      must_change_password: Boolean(dbUser.must_change_password),
    };

    return next();
  } catch (error) {
    console.error('Auth DB verification error:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Authentication verification temporarily unavailable.' });
  }
}

/**
 * Server-Side Role Enforcement Middleware.
 * Ensures user has the minimum required role level before accessing route,
 * and logs `AUTHZ_DENIED` to audit_logs on 403 responses.
 */
export function requireRole(minimumRole: UserRole) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const userLevel = ROLE_HIERARCHY[req.user.role] ?? 0;
    const requiredLevel = ROLE_HIERARCHY[minimumRole] ?? 99;

    if (userLevel < requiredLevel) {
      await logAudit(
        req.user,
        'AUTHZ_DENIED',
        'rbac',
        req.originalUrl || req.path,
        req.ip || '127.0.0.1',
        {
          required_role: minimumRole,
          actual_role: req.user.role,
          method: req.method,
        }
      );
      return res.status(403).json({
        error: `Forbidden. ${minimumRole.replace('_', ' ')} permissions or higher required.`,
      });
    }

    return next();
  };
}

/**
 * Audit Logging Utility Function.
 * Logs state-changing admin actions and security events to audit_logs table.
 */
export async function logAudit(
  user: AuthenticatedUser | undefined,
  action: string,
  entity: string,
  entityId: string | null,
  ipAddress: string,
  details: Record<string, any> = {}
) {
  if (process.env.NODE_ENV === 'test' && process.env.ENFORCE_DB_AUTH_IN_TESTS !== 'true') {
    return;
  }

  try {
    const validUuidUserId = user?.id && UUID_REGEX.test(user.id) ? user.id : null;
    const enrichedDetails =
      user?.id && !validUuidUserId ? { ...details, actor_id: user.id } : details;

    const text = `
      INSERT INTO audit_logs (user_id, user_email, action, entity, entity_id, ip_address, details)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `;
    const params = [
      validUuidUserId,
      user?.email || 'system',
      action,
      entity,
      entityId,
      ipAddress,
      JSON.stringify(enrichedDetails),
    ];
    await query(text, params);
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Failed to log audit event:', error instanceof Error ? error.message : error);
    }
  }
}
