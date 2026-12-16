import { Router, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, query } from '../db/index';
import {
  authenticateToken,
  requireRole,
  logAudit,
  AuthenticatedRequest,
  ROLE_HIERARCHY,
} from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimiter';
import { uuidSchema, changePasswordSchema } from '../utils/validation';
import { generateTempPassword } from '../utils/password';

const router = Router();

// Protect all user management routes with JWT authentication
router.use(authenticateToken);

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(200, 'Name is too long'),
  email: z.string().trim().email('Invalid email address').max(255),
  role: z.enum(['super_admin', 'admin', 'member', 'editor']),
});

const updateRoleSchema = z.object({
  role: z.enum(['super_admin', 'admin', 'member', 'editor']),
});

async function resolveUniqueTeamSlug(
  runner: { query: PoolClient['query'] },
  baseName: string
): Promise<string> {
  const baseSlug =
    baseName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 180) || 'member';

  let candidate = baseSlug;
  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await runner.query('SELECT id FROM team_members WHERE slug = $1 LIMIT 1', [candidate]);
    if (existing.rows.length === 0) {
      return candidate;
    }
    candidate = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
  }
  return `${baseSlug}-${crypto.randomBytes(4).toString('hex')}`;
}

// ─────────────────────────────────────────────────────
// GET / — List all users
// ─────────────────────────────────────────────────────
router.get('/', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawLimit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 200;
    const rawOffset = typeof req.query.offset === 'string' ? parseInt(req.query.offset, 10) : 0;
    const parsedLimit = Math.min(Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 200, 1), 500);
    const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);

    const result = await query(
      `SELECT id, name, email, role, is_active, must_change_password, last_login, created_at
         FROM users
        ORDER BY created_at DESC
        LIMIT $1 OFFSET $2`,
      [parsedLimit, parsedOffset]
    );
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

// ─────────────────────────────────────────────────────
// POST / — Create user + auto team_member record in a DB transaction
// ─────────────────────────────────────────────────────
router.post('/', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const parseResult = createUserSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: parseResult.error.issues[0]?.message || 'Validation failed' });
  }

  const { name, email, role } = parseResult.data;
  const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
  const targetRank = ROLE_HIERARCHY[role] ?? 99;

  // Only super_admin may create peer/super_admin accounts; admin can only create lower-ranked roles
  if (req.user?.role !== 'super_admin' && targetRank >= actorRank) {
    return res.status(403).json({ error: 'Forbidden. You can only create accounts with lower privileges than your own.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const trimmedName = name.trim();
  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query('SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }

    const userResult = await client.query(
      `INSERT INTO users (name, email, password_hash, role, is_active, must_change_password)
       VALUES ($1, $2, $3, $4, TRUE, TRUE)
       RETURNING id, name, email, role, is_active, must_change_password, created_at`,
      [trimmedName, normalizedEmail, passwordHash, role]
    );
    const createdUser = userResult.rows[0];

    // Link existing unlinked team_member with matching email if present, otherwise insert with disambiguated slug
    const existingTeam = await client.query(
      `SELECT id FROM team_members
        WHERE user_id IS NULL AND LOWER(social_links->>'email') = $1
        LIMIT 1`,
      [normalizedEmail]
    );

    if (existingTeam.rows.length > 0) {
      await client.query(
        'UPDATE team_members SET user_id = $1, updated_at = NOW() WHERE id = $2',
        [createdUser.id, existingTeam.rows[0].id]
      );
    } else {
      const uniqueSlug = await resolveUniqueTeamSlug(client, trimmedName);
      const defaultTitle =
        role === 'super_admin' || role === 'admin'
          ? 'Executive Admin'
          : role === 'editor'
            ? 'Research Editor'
            : 'Associate Researcher';

      await client.query(
        `INSERT INTO team_members (user_id, name, slug, role, team, social_links, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [
          createdUser.id,
          trimmedName,
          uniqueSlug,
          defaultTitle,
          'Atmospheric & Attribution Science',
          JSON.stringify({ email: normalizedEmail }),
        ]
      );
    }

    await client.query('COMMIT');

    await logAudit(req.user, 'CREATE_USER', 'users', createdUser.id, req.ip || '127.0.0.1', {
      email: normalizedEmail,
      role,
    });

    res.set('Cache-Control', 'no-store');
    return res.status(201).json({ ...createdUser, temp_password: tempPassword });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }
    return res.status(500).json({ error: 'Failed to create user account.' });
  } finally {
    client.release();
  }
});

// ─────────────────────────────────────────────────────
// PUT /me/change-password — Logged-in user changes their OWN password
// ─────────────────────────────────────────────────────
router.put('/me/change-password', authRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userIdParse = uuidSchema.safeParse(req.user?.id);
    if (!userIdParse.success) {
      return res.status(401).json({ error: 'Invalid user session.' });
    }
    const userId = userIdParse.data;

    const parseResult = changePasswordSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: parseResult.error.issues[0]?.message || 'Validation failed' });
    }

    const { current_password, new_password } = parseResult.data;

    const userResult = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isValid = await bcrypt.compare(current_password, userResult.rows[0].password_hash);
    if (!isValid) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const newHash = await bcrypt.hash(new_password, 12);
    await query(
      `UPDATE users
          SET password_hash = $1,
              must_change_password = FALSE,
              token_version = token_version + 1,
              updated_at = NOW()
        WHERE id = $2`,
      [newHash, userId]
    );

    await logAudit(req.user, 'CHANGE_OWN_PASSWORD', 'users', userId, req.ip || '127.0.0.1');

    res.set('Cache-Control', 'no-store');
    return res.json({ message: 'Password changed successfully.' });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to change password.' });
  }
});

// ─────────────────────────────────────────────────────
// PUT /:id/reset-password — Super Admin resets a lower-privilege user's password
// ─────────────────────────────────────────────────────
router.put('/:id/reset-password', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const id = idParse.data;

    if (id === req.user?.id) {
      return res.status(400).json({ error: 'Use change-password to update your own password.' });
    }

    const existing = await query('SELECT id, name, email, role FROM users WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const target = existing.rows[0];
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const targetRank = ROLE_HIERARCHY[target.role] ?? 99;

    if (actorRank <= targetRank) {
      return res.status(403).json({
        error: 'Forbidden. Cannot reset password for an account with equal or higher privileges.',
      });
    }

    const tempPassword = generateTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    await query(
      `UPDATE users
          SET password_hash = $1,
              must_change_password = TRUE,
              token_version = token_version + 1,
              updated_at = NOW()
        WHERE id = $2`,
      [passwordHash, id]
    );

    await logAudit(req.user, 'RESET_USER_PASSWORD', 'users', id, req.ip || '127.0.0.1', {
      email: target.email,
    });

    res.set('Cache-Control', 'no-store');
    return res.json({
      message: 'Password reset successfully.',
      temp_password: tempPassword,
      email: target.email,
      name: target.name,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// ─────────────────────────────────────────────────────
// PUT /:id/role — Change user role (Super Admin only)
// ─────────────────────────────────────────────────────
router.put('/:id/role', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  const idParse = uuidSchema.safeParse(req.params.id);
  if (!idParse.success) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const id = idParse.data;

  if (id === req.user?.id) {
    return res.status(400).json({ error: 'You cannot change your own role.' });
  }

  const roleParse = updateRoleSchema.safeParse(req.body);
  if (!roleParse.success) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  const { role } = roleParse.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const targetRes = await client.query(
      'SELECT id, role, is_active FROM users WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (targetRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found.' });
    }

    const target = targetRes.rows[0];
    if (target.role === 'super_admin' && role !== 'super_admin') {
      const remainingSuperAdmins = await client.query(
        `SELECT id FROM users
          WHERE role = 'super_admin' AND is_active = TRUE AND id != $1
          FOR UPDATE`,
        [id]
      );
      if (remainingSuperAdmins.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cannot demote the last active Super Admin.' });
      }
    }

    const result = await client.query(
      `UPDATE users
          SET role = $1,
              token_version = token_version + 1,
              updated_at = NOW()
        WHERE id = $2
        RETURNING id, name, email, role`,
      [role, id]
    );

    await client.query('COMMIT');

    await logAudit(req.user, 'CHANGE_USER_ROLE', 'users', id, req.ip || '127.0.0.1', {
      previousRole: target.role,
      newRole: role,
    });
    return res.json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ error: 'Failed to update user role.' });
  } finally {
    client.release();
  }
});

// ─────────────────────────────────────────────────────
// PUT /:id/toggle-status — Activate / Deactivate lower-privilege user
// ─────────────────────────────────────────────────────
router.put('/:id/toggle-status', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const id = idParse.data;

    if (id === req.user?.id) {
      return res.status(400).json({ error: 'You cannot deactivate your own account.' });
    }

    const existing = await query('SELECT id, is_active, role FROM users WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const target = existing.rows[0];
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const targetRank = ROLE_HIERARCHY[target.role] ?? 99;

    if (actorRank <= targetRank) {
      return res.status(403).json({
        error: 'Forbidden. You can only modify account status for users with lower privileges than your own.',
      });
    }

    const newStatus = !target.is_active;
    const result = await query(
      `UPDATE users
          SET is_active = $1,
              token_version = CASE WHEN $1 = FALSE THEN token_version + 1 ELSE token_version END,
              updated_at = NOW()
        WHERE id = $2
        RETURNING id, email, is_active`,
      [newStatus, id]
    );

    await logAudit(req.user, 'TOGGLE_USER_STATUS', 'users', id, req.ip || '127.0.0.1', { newStatus });
    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to toggle user status.' });
  }
});

// ─────────────────────────────────────────────────────
// DELETE /:id — Delete user + linked team_member in a DB transaction (Super Admin only)
// ─────────────────────────────────────────────────────
router.delete('/:id', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  const idParse = uuidSchema.safeParse(req.params.id);
  if (!idParse.success) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const id = idParse.data;

  if (id === req.user?.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      'SELECT id, name, email, role, is_active FROM users WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existing.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found.' });
    }

    const target = existing.rows[0];
    if (target.role === 'super_admin') {
      const remainingSuperAdmins = await client.query(
        `SELECT id FROM users
          WHERE role = 'super_admin' AND is_active = TRUE AND id != $1
          FOR UPDATE`,
        [id]
      );
      if (remainingSuperAdmins.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cannot delete the last active Super Admin.' });
      }
    }

    // Delete linked team_members strictly by user_id FK
    await client.query('DELETE FROM team_members WHERE user_id = $1', [id]);
    await client.query('DELETE FROM users WHERE id = $1', [id]);

    await client.query('COMMIT');

    await logAudit(req.user, 'DELETE_USER', 'users', id, req.ip || '127.0.0.1', {
      name: target.name,
      email: target.email,
      role: target.role,
    });
    return res.json({ message: 'User account deleted successfully.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ error: 'Failed to delete user.' });
  } finally {
    client.release();
  }
});

export default router;
