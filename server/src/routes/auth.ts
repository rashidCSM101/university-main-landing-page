import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import { z } from 'zod';
import { ENV } from '../config/env';
import { query } from '../db/index';
import { loginSchema } from '../utils/validation';
import { authRateLimiter } from '../middleware/rateLimiter';
import { authenticateToken, logAudit, AuthenticatedRequest, AuthenticatedUser } from '../middleware/auth';

const router = Router();

// Precomputed cost-12 bcrypt dummy hash to equalize login timing when user does not exist
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('__wenclims_timing_equalization_dummy_secret__', 12);
const PENDING_TOTP_PREFIX = 'pending:';
const ACCESS_TOKEN_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes
const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getActiveTotpSecret(rawSecret: string | null | undefined): string | null {
  if (!rawSecret || rawSecret.trim() === '' || rawSecret.startsWith(PENDING_TOTP_PREFIX)) {
    return null;
  }
  return rawSecret;
}

function getBaseCookieOptions() {
  return {
    httpOnly: true,
    secure: ENV.isProduction,
    sameSite: 'strict' as const,
    path: '/',
  };
}

function clearAuthCookies(res: Response) {
  const opts = getBaseCookieOptions();
  res.clearCookie('accessToken', opts);
  res.clearCookie('refreshToken', opts);
}

function issueAuthTokens(
  res: Response,
  user: {
    id: string;
    name: string;
    email: string;
    role: AuthenticatedUser['role'];
    token_version?: number | string | null;
  }
) {
  const tokenVersion = Number(user.token_version ?? 0);
  const tokenPayload = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    token_version: tokenVersion,
  };

  const accessToken = jwt.sign(tokenPayload, ENV.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '15m',
  });

  const refreshToken = jwt.sign(
    {
      id: user.id,
      token_version: tokenVersion,
      jti: crypto.randomUUID(),
    },
    ENV.JWT_REFRESH_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: '7d',
    }
  );

  const baseOpts = getBaseCookieOptions();
  res.cookie('accessToken', accessToken, {
    ...baseOpts,
    maxAge: ACCESS_TOKEN_MAX_AGE_MS,
  });
  res.cookie('refreshToken', refreshToken, {
    ...baseOpts,
    maxAge: REFRESH_TOKEN_MAX_AGE_MS,
  });
  res.set('Cache-Control', 'no-store');

  return { accessToken, refreshToken, tokenPayload };
}

function verifyTotpCode(
  secret: string,
  token: string,
  lastTotpStep: number | string | null | undefined
): { valid: true; matchedStep: number } | { valid: false; reason: 'invalid_code' | 'replay_detected' } {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const currentStep = Math.floor(nowSeconds / 30);

  const deltaResult = speakeasy.totp.verifyDelta({
    secret,
    encoding: 'base32',
    token: token.trim(),
    time: nowSeconds,
    step: 30,
    window: 1,
  });

  if (!deltaResult) {
    return { valid: false, reason: 'invalid_code' };
  }

  const matchedStep = currentStep + deltaResult.delta;
  const previousStep =
    lastTotpStep !== null && lastTotpStep !== undefined ? Number(lastTotpStep) : null;

  if (previousStep !== null && !Number.isNaN(previousStep) && matchedStep <= previousStep) {
    return { valid: false, reason: 'replay_detected' };
  }

  return { valid: true, matchedStep };
}

const totpVerifySchema = z
  .object({
    totp: z.string().trim().min(6).max(10).optional(),
    code: z.string().trim().min(6).max(10).optional(),
    token: z.string().trim().min(6).max(10).optional(),
  })
  .refine((data) => Boolean(data.totp || data.code || data.token), {
    message: 'A 6-digit 2FA verification code is required.',
  });

const totpDisableSchema = z.object({
  password: z.string().min(1, 'Current password is required').max(128),
  totp: z.string().trim().min(6).max(10).optional(),
  code: z.string().trim().min(6).max(10).optional(),
  token: z.string().trim().min(6).max(10).optional(),
});

/**
 * POST /api/v1/auth/login
 * Admin & Editor Authentication Endpoint
 */
router.post('/login', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const { email, password, totp } = parseResult.data;

    // Fetch user with parameterized query (case-insensitive email)
    const result = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    const user = result.rows[0];

    if (!user || !user.is_active) {
      // Equalize response timing against valid user bcrypt verification
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      await logAudit(undefined, 'LOGIN_FAILED', 'users', user?.id || null, req.ip || '127.0.0.1', {
        email,
        reason: !user ? 'user_not_found' : 'account_inactive',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Verify bcrypt password
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      await logAudit(undefined, 'LOGIN_FAILED', 'users', user.id, req.ip || '127.0.0.1', { email });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Verify TOTP 2FA if user has an active totp_secret configured
    const activeTotpSecret = getActiveTotpSecret(user.totp_secret);
    if (activeTotpSecret) {
      if (!totp) {
        return res.status(401).json({ error: '2FA verification code is required.', requires_2fa: true });
      }

      const totpCheck = verifyTotpCode(activeTotpSecret, totp, user.last_totp_step);
      if (!totpCheck.valid) {
        await logAudit(undefined, 'LOGIN_2FA_FAILED', 'users', user.id, req.ip || '127.0.0.1', {
          email,
          reason: totpCheck.reason,
        });
        return res.status(401).json({
          error:
            totpCheck.reason === 'replay_detected'
              ? '2FA code has already been used. Please wait for the next code.'
              : 'Invalid 2FA code.',
        });
      }

      // Atomically persist last_totp_step & last_login to prevent concurrent TOTP replay
      const stepUpdate = await query(
        `UPDATE users
            SET last_login = NOW(),
                last_totp_step = $2
          WHERE id = $1
            AND (last_totp_step IS NULL OR last_totp_step < $2)
          RETURNING id`,
        [user.id, totpCheck.matchedStep]
      );

      if (stepUpdate.rows.length === 0) {
        await logAudit(undefined, 'LOGIN_2FA_FAILED', 'users', user.id, req.ip || '127.0.0.1', {
          email,
          reason: 'replay_race',
        });
        return res.status(401).json({ error: '2FA code has already been used. Please wait for the next code.' });
      }
    } else {
      await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
    }

    const { accessToken, tokenPayload } = issueAuthTokens(res, user);
    const mustChangePassword = Boolean(user.must_change_password);

    await logAudit(tokenPayload, 'LOGIN_SUCCESS', 'users', user.id, req.ip || '127.0.0.1');

    return res.json({
      message: 'Login successful',
      token: accessToken,
      must_change_password: mustChangePassword,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        must_change_password: mustChangePassword,
        two_factor_enabled: Boolean(activeTotpSecret),
      },
    });
  } catch (error) {
    console.error('Login error:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

/**
 * POST /api/v1/auth/refresh
 * Rotate Refresh Token & issue new Access Token using httpOnly Refresh Cookie
 */
router.post('/refresh', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken || typeof refreshToken !== 'string') {
      return res.status(401).json({ error: 'Refresh token missing.' });
    }

    const decoded = jwt.verify(refreshToken, ENV.JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
    }) as { id: string; token_version?: number };

    const result = await query(
      'SELECT id, name, email, role, token_version, must_change_password, totp_secret FROM users WHERE id = $1 AND is_active = TRUE',
      [decoded.id]
    );

    if (result.rows.length === 0) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'User not found or inactive.' });
    }

    const existingUser = result.rows[0];
    const currentVersion = Number(existingUser.token_version ?? 0);
    const tokenVersion = Number(decoded.token_version ?? 0);

    if (tokenVersion !== currentVersion) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Refresh token has been revoked.' });
    }

    // Atomically rotate token_version so old refresh tokens cannot be replayed
    const rotatedResult = await query(
      `UPDATE users
          SET token_version = token_version + 1,
              updated_at = NOW()
        WHERE id = $1
          AND token_version = $2
          AND is_active = TRUE
        RETURNING id, name, email, role, token_version, must_change_password, totp_secret`,
      [existingUser.id, currentVersion]
    );

    if (rotatedResult.rows.length === 0) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Refresh token already rotated.' });
    }

    const updatedUser = rotatedResult.rows[0];
    const { accessToken } = issueAuthTokens(res, updatedUser);
    const mustChangePassword = Boolean(updatedUser.must_change_password);

    return res.json({
      token: accessToken,
      must_change_password: mustChangePassword,
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        must_change_password: mustChangePassword,
        two_factor_enabled: Boolean(getActiveTotpSecret(updatedUser.totp_secret)),
      },
    });
  } catch {
    clearAuthCookies(res);
    return res.status(403).json({ error: 'Invalid refresh token.' });
  }
});

/**
 * POST /api/v1/auth/logout
 * Invalidate session (increment token_version) & clear both cookies even if accessToken expired
 */
router.post('/logout', async (req: Request, res: Response) => {
  let userId: string | null = null;

  const refreshToken = req.cookies?.refreshToken;
  if (typeof refreshToken === 'string' && refreshToken.trim() !== '') {
    try {
      const decoded = jwt.verify(refreshToken, ENV.JWT_REFRESH_SECRET, {
        algorithms: ['HS256'],
      }) as { id?: string };
      if (typeof decoded?.id === 'string') {
        userId = decoded.id;
      }
    } catch {
      // Ignore expired/invalid refresh token and still clear cookies
    }
  }

  if (!userId) {
    const authHeader = req.headers['authorization'];
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const accessCookie =
      typeof req.cookies?.accessToken === 'string' ? req.cookies.accessToken.trim() : undefined;
    const candidateAccess = bearerToken || accessCookie;

    if (candidateAccess) {
      try {
        const decoded = jwt.verify(candidateAccess, ENV.JWT_SECRET, {
          algorithms: ['HS256'],
          ignoreExpiration: true,
        }) as { id?: string };
        if (typeof decoded?.id === 'string') {
          userId = decoded.id;
        }
      } catch {
        // Ignore invalid signature
      }
    }
  }

  if (userId) {
    try {
      const updated = await query(
        `UPDATE users
            SET token_version = token_version + 1,
                updated_at = NOW()
          WHERE id = $1
          RETURNING id, name, email, role`,
        [userId]
      );
      if (updated.rows.length > 0) {
        await logAudit(updated.rows[0], 'LOGOUT', 'users', userId, req.ip || '127.0.0.1');
      }
    } catch {
      // Best-effort DB revocation; always proceed to clear cookies
    }
  }

  clearAuthCookies(res);
  res.set('Cache-Control', 'no-store');
  return res.json({ message: 'Logged out successfully.' });
});

/**
 * GET /api/v1/auth/me
 * Get Current User Profile
 */
router.get('/me', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  res.set('Cache-Control', 'no-store');
  return res.json({ user: req.user });
});

/**
 * POST /api/v1/auth/2fa/setup
 * Generate a pending TOTP secret for the authenticated user (activated only upon /2fa/verify)
 */
router.post('/2fa/setup', authenticateToken, authRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const result = await query('SELECT id, email, totp_secret FROM users WHERE id = $1 AND is_active = TRUE', [
      req.user.id,
    ]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const dbUser = result.rows[0];
    if (getActiveTotpSecret(dbUser.totp_secret)) {
      return res.status(400).json({
        error: 'Two-factor authentication is already enabled. Disable it first to reconfigure.',
      });
    }

    const generated = speakeasy.generateSecret({
      length: 20,
      name: `WenClims (${dbUser.email})`,
      issuer: 'WenClims',
    });

    await query('UPDATE users SET totp_secret = $1, updated_at = NOW() WHERE id = $2', [
      `${PENDING_TOTP_PREFIX}${generated.base32}`,
      req.user.id,
    ]);

    await logAudit(req.user, '2FA_SETUP_INITIATED', 'users', req.user.id, req.ip || '127.0.0.1');

    res.set('Cache-Control', 'no-store');
    return res.json({
      message: 'Scan the secret in your authenticator app and confirm with POST /api/v1/auth/2fa/verify.',
      secret: generated.base32,
      otpauth_url: generated.otpauth_url,
    });
  } catch (error) {
    console.error('2FA setup error:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Failed to initialize 2FA setup.' });
  }
});

/**
 * POST /api/v1/auth/2fa/verify
 * Verify a 6-digit TOTP code and activate 2FA on the authenticated user's account
 */
router.post('/2fa/verify', authenticateToken, authRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const parseResult = totpVerifySchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const code = (parseResult.data.totp || parseResult.data.code || parseResult.data.token)!;

    const result = await query(
      'SELECT id, totp_secret, last_totp_step FROM users WHERE id = $1 AND is_active = TRUE',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const rawSecret: string | null = result.rows[0].totp_secret;
    if (!rawSecret) {
      return res.status(400).json({ error: '2FA setup has not been initiated. Call POST /api/v1/auth/2fa/setup first.' });
    }

    const candidateSecret = rawSecret.startsWith(PENDING_TOTP_PREFIX)
      ? rawSecret.slice(PENDING_TOTP_PREFIX.length)
      : rawSecret;

    const totpCheck = verifyTotpCode(candidateSecret, code, result.rows[0].last_totp_step);
    if (!totpCheck.valid) {
      await logAudit(req.user, '2FA_VERIFY_FAILED', 'users', req.user.id, req.ip || '127.0.0.1', {
        reason: totpCheck.reason,
      });
      return res.status(400).json({
        error:
          totpCheck.reason === 'replay_detected'
            ? '2FA code has already been used. Please wait for the next code.'
            : 'Invalid 2FA verification code.',
      });
    }

    await query(
      'UPDATE users SET totp_secret = $1, last_totp_step = $2, updated_at = NOW() WHERE id = $3',
      [candidateSecret, totpCheck.matchedStep, req.user.id]
    );

    await logAudit(req.user, '2FA_ENABLED', 'users', req.user.id, req.ip || '127.0.0.1');

    return res.json({
      message: 'Two-factor authentication enabled successfully.',
      two_factor_enabled: true,
    });
  } catch (error) {
    console.error('2FA verify error:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Failed to verify 2FA code.' });
  }
});

/**
 * POST /api/v1/auth/2fa/disable
 * Disable 2FA after verifying current password and active TOTP code
 */
router.post('/2fa/disable', authenticateToken, authRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const parseResult = totpDisableSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const { password } = parseResult.data;
    const code = parseResult.data.totp || parseResult.data.code || parseResult.data.token;

    const result = await query(
      'SELECT id, name, email, role, password_hash, totp_secret, last_totp_step FROM users WHERE id = $1 AND is_active = TRUE',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const dbUser = result.rows[0];
    const isPasswordValid = await bcrypt.compare(password, dbUser.password_hash);
    if (!isPasswordValid) {
      await logAudit(req.user, '2FA_DISABLE_FAILED', 'users', req.user.id, req.ip || '127.0.0.1', {
        reason: 'invalid_password',
      });
      return res.status(401).json({ error: 'Invalid password.' });
    }

    const activeSecret = getActiveTotpSecret(dbUser.totp_secret);
    if (activeSecret) {
      if (!code) {
        return res.status(400).json({ error: 'Current 2FA verification code is required to disable 2FA.' });
      }
      const totpCheck = verifyTotpCode(activeSecret, code, dbUser.last_totp_step);
      if (!totpCheck.valid) {
        await logAudit(req.user, '2FA_DISABLE_FAILED', 'users', req.user.id, req.ip || '127.0.0.1', {
          reason: totpCheck.reason,
        });
        return res.status(401).json({ error: 'Invalid 2FA code.' });
      }
    }

    const updated = await query(
      `UPDATE users
          SET totp_secret = NULL,
              last_totp_step = NULL,
              token_version = token_version + 1,
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, name, email, role, token_version`,
      [req.user.id]
    );

    const { accessToken } = issueAuthTokens(res, updated.rows[0]);
    await logAudit(req.user, '2FA_DISABLED', 'users', req.user.id, req.ip || '127.0.0.1');

    return res.json({
      message: 'Two-factor authentication disabled successfully.',
      two_factor_enabled: false,
      token: accessToken,
    });
  } catch (error) {
    console.error('2FA disable error:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Failed to disable 2FA.' });
  }
});

export default router;
