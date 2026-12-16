import { Router, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { PoolClient } from 'pg';
import { pool, query } from '../db/index';
import { teamMemberSchema, uuidSchema } from '../utils/validation';
import {
  authenticateToken,
  requireRole,
  logAudit,
  AuthenticatedRequest,
  ROLE_HIERARCHY,
} from '../middleware/auth';
import { generateTempPassword } from '../utils/password';

const router = Router();
router.use(authenticateToken);

function parseSocialLinks(raw: unknown): Record<string, any> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...parsed };
      }
    } catch {
      return {};
    }
    return {};
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, any>) };
  }
  return {};
}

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

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawLimit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 200;
    const rawOffset = typeof req.query.offset === 'string' ? parseInt(req.query.offset, 10) : 0;
    const parsedLimit = Math.min(Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 200, 1), 500);
    const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);

    const result = await query(
      'SELECT * FROM team_members ORDER BY sort_order ASC, name ASC LIMIT $1 OFFSET $2',
      [parsedLimit, parsedOffset]
    );

    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];

    if (isAdminPlus) {
      return res.json(result.rows);
    }

    // Non-admins only retain social_links.email on their own linked row
    const sanitized = result.rows.map((row) => {
      const sl = parseSocialLinks(row.social_links);
      const isOwn =
        (row.user_id && req.user?.id && row.user_id === req.user.id) ||
        (!row.user_id &&
          typeof sl.email === 'string' &&
          req.user?.email &&
          sl.email.trim().toLowerCase() === req.user.email.trim().toLowerCase());
      if (!isOwn) {
        delete sl.email;
      }
      return { ...row, social_links: sl };
    });

    return res.json(sanitized);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch team members.' });
  }
});

// GET /me — Returns the current user's team member record (matched by user_id, fallback to social_links.email ONLY if user_id IS NULL)
router.get('/me', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id && uuidSchema.safeParse(req.user.id).success ? req.user.id : null;
    const userEmail = (req.user?.email || '').trim().toLowerCase();
    const userName = (req.user?.name || '').trim() || 'Team Member';

    let result;
    if (userId) {
      result = await query(
        `SELECT * FROM team_members
          WHERE user_id = $1
             OR (user_id IS NULL AND $2 <> '' AND LOWER(social_links->>'email') = $2)
          ORDER BY (user_id = $1) DESC, created_at ASC
          LIMIT 1`,
        [userId, userEmail]
      );
    } else if (userEmail) {
      result = await query(
        `SELECT * FROM team_members
          WHERE user_id IS NULL AND LOWER(social_links->>'email') = $1
          ORDER BY created_at ASC
          LIMIT 1`,
        [userEmail]
      );
    } else {
      return res.status(404).json({ error: 'Team member record not found.' });
    }

    // Backfill user_id if matched via legacy unlinked email fallback
    if (result.rows.length > 0 && !result.rows[0].user_id && userId) {
      const linked = await query(
        'UPDATE team_members SET user_id = $1, updated_at = NOW() WHERE id = $2 AND user_id IS NULL RETURNING *',
        [userId, result.rows[0].id]
      );
      if (linked.rows.length > 0) {
        result = linked;
      }
    }

    // Auto-create linked team_member record if missing (using a disambiguated slug — never overwriting another profile)
    if (result.rows.length === 0 && userEmail) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const uniqueSlug = await resolveUniqueTeamSlug(client, userName);
        const insertRes = await client.query(
          `INSERT INTO team_members (user_id, name, slug, role, team, photo, bio, social_links, sort_order, show_on_home, is_active)
           VALUES ($1, $2, $3, 'Associate Researcher', 'Research', NULL, NULL, $4, 99, FALSE, TRUE)
           RETURNING *`,
          [userId, userName, uniqueSlug, JSON.stringify({ email: userEmail })]
        );
        await client.query('COMMIT');
        result = insertRes;
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Team member record not found.' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch personal team record.' });
  }
});

router.post('/', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Invalid request payload.' });
  }

  const parseResult = teamMemberSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
  }

  const item = parseResult.data;
  const socialLinks: Record<string, any> = { ...(item.social_links || {}) };
  const rawEmail =
    typeof socialLinks.email === 'string'
      ? socialLinks.email
      : typeof req.body.email === 'string'
        ? req.body.email
        : '';
  const memberEmail = rawEmail.trim().toLowerCase();

  if (memberEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(memberEmail) || memberEmail.length > 255) {
      return res.status(400).json({ error: 'Invalid email address format.' });
    }
    socialLinks.email = memberEmail;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let linkedUserId: string | null = null;
    let tempPassword = '';

    if (memberEmail) {
      const existingUser = await client.query('SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1', [memberEmail]);
      if (existingUser.rows.length > 0) {
        linkedUserId = existingUser.rows[0].id;
      } else {
        tempPassword = generateTempPassword();
        const passwordHash = await bcrypt.hash(tempPassword, 12);
        const insertedUser = await client.query(
          `INSERT INTO users (name, email, password_hash, role, is_active, must_change_password)
           VALUES ($1, $2, $3, 'member', TRUE, TRUE)
           RETURNING id`,
          [item.name.trim(), memberEmail, passwordHash]
        );
        linkedUserId = insertedUser.rows[0].id;
      }
    }

    const insertTeamRes = await client.query(
      `INSERT INTO team_members (user_id, name, slug, role, team, photo, bio, social_links, sort_order, show_on_home, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        linkedUserId,
        item.name.trim(),
        item.slug.trim(),
        item.role || 'Associate Researcher',
        item.team || null,
        item.photo || null,
        item.bio || null,
        JSON.stringify(socialLinks),
        item.sort_order ?? 0,
        item.show_on_home ?? false,
        item.is_active,
      ]
    );

    await client.query('COMMIT');

    const createdTeamMember = insertTeamRes.rows[0];
    await logAudit(req.user, 'CREATE_TEAM_MEMBER', 'team_members', createdTeamMember.id, req.ip || '127.0.0.1', {
      name: item.name.trim(),
      email: memberEmail || undefined,
      user_id: linkedUserId,
    });

    res.set('Cache-Control', 'no-store');
    return res.status(201).json({
      ...createdTeamMember,
      temp_password: tempPassword,
      user_email: memberEmail,
    });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Team member or user with this slug or email already exists.' });
    }
    return res.status(500).json({ error: 'Failed to create team member.' });
  } finally {
    client.release();
  }
});

router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid team member ID.' });
    }
    const id = idParse.data;

    if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request payload.' });
    }

    const existing = await query('SELECT * FROM team_members WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Team member not found.' });
    }

    const existingRow = existing.rows[0];
    const existingSocialLinks = parseSocialLinks(existingRow.social_links);

    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];

    let candidatePayload: Record<string, any>;
    let nextUserId: string | null = existingRow.user_id || null;

    if (!isAdminPlus) {
      // Match non-admin ownership strictly by user_id, falling back to social_links.email ONLY when user_id IS NULL (never by display name)
      const matchesUserId = Boolean(existingRow.user_id && req.user?.id && existingRow.user_id === req.user.id);
      const existingEmail =
        typeof existingSocialLinks.email === 'string' ? existingSocialLinks.email.trim().toLowerCase() : '';
      const requestorEmail = (req.user?.email || '').trim().toLowerCase();
      const matchesEmailFallback =
        !existingRow.user_id && Boolean(existingEmail && requestorEmail && existingEmail === requestorEmail);

      if (!matchesUserId && !matchesEmailFallback) {
        return res.status(403).json({ error: 'Permission denied. You can only edit your own personal profile.' });
      }

      if (!nextUserId && req.user?.id && uuidSchema.safeParse(req.user.id).success) {
        nextUserId = req.user.id;
      }

      // Allow non-admins to update ONLY photo, bio, specialization, and validated non-email social_links
      const incomingLinksRaw =
        typeof req.body.social_links === 'object' &&
        req.body.social_links !== null &&
        !Array.isArray(req.body.social_links)
          ? (req.body.social_links as Record<string, any>)
          : {};

      const mergedSocialLinks: Record<string, any> = { ...existingSocialLinks };
      for (const [key, val] of Object.entries(incomingLinksRaw)) {
        const lowerKey = key.toLowerCase();
        // Prevent non-admins from mutating login/ownership email or division/team privilege labels
        if (lowerKey === 'email' || lowerKey === 'division') {
          continue;
        }
        mergedSocialLinks[key] = val;
      }

      if (typeof req.body.specialization === 'string') {
        mergedSocialLinks.specialization = req.body.specialization.trim().slice(0, 300);
      }

      // Enforce immutable preservation of existing social_links.email
      if (Object.prototype.hasOwnProperty.call(existingSocialLinks, 'email')) {
        mergedSocialLinks.email = existingSocialLinks.email;
      } else {
        delete mergedSocialLinks.email;
      }

      candidatePayload = {
        name: existingRow.name,
        slug: existingRow.slug,
        role: existingRow.role,
        team: existingRow.team,
        photo: req.body.photo !== undefined ? req.body.photo : existingRow.photo,
        bio: req.body.bio !== undefined ? req.body.bio : existingRow.bio,
        social_links: mergedSocialLinks,
        sort_order: existingRow.sort_order ?? 0,
        show_on_home: existingRow.show_on_home ?? false,
        is_active: existingRow.is_active ?? true,
      };
    } else {
      const incomingBody = req.body as Record<string, any>;
      candidatePayload = {
        ...incomingBody,
        name: incomingBody.name || existingRow.name,
        slug: incomingBody.slug || existingRow.slug,
        role: incomingBody.role !== undefined ? incomingBody.role : existingRow.role,
        team: incomingBody.team !== undefined ? incomingBody.team : existingRow.team,
        photo: incomingBody.photo !== undefined ? incomingBody.photo : existingRow.photo,
        bio: incomingBody.bio !== undefined ? incomingBody.bio : existingRow.bio,
        social_links:
          incomingBody.social_links !== undefined ? incomingBody.social_links : existingSocialLinks,
        sort_order: incomingBody.sort_order !== undefined ? incomingBody.sort_order : (existingRow.sort_order ?? 0),
        show_on_home:
          incomingBody.show_on_home !== undefined ? incomingBody.show_on_home : (existingRow.show_on_home ?? false),
        is_active: incomingBody.is_active !== undefined ? incomingBody.is_active : (existingRow.is_active ?? true),
      };
    }

    const parseResult = teamMemberSchema.safeParse(candidatePayload);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const item = parseResult.data;
    const result = await query(
      `UPDATE team_members
          SET user_id = $1,
              name = $2,
              slug = $3,
              role = $4,
              team = $5,
              photo = $6,
              bio = $7,
              social_links = $8,
              sort_order = $9,
              show_on_home = $10,
              is_active = $11,
              updated_at = NOW()
        WHERE id = $12
        RETURNING *`,
      [
        nextUserId,
        item.name.trim(),
        item.slug.trim(),
        item.role || existingRow.role,
        item.team || null,
        item.photo || null,
        item.bio || null,
        JSON.stringify(item.social_links || {}),
        item.sort_order ?? 0,
        item.show_on_home ?? false,
        item.is_active,
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Team member not found.' });
    }

    await logAudit(req.user, 'UPDATE_TEAM_MEMBER', 'team_members', id, req.ip || '127.0.0.1', {
      name: item.name,
    });

    return res.json(result.rows[0]);
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Team member with this slug already exists.' });
    }
    return res.status(500).json({ error: 'Failed to update team member.' });
  }
});

router.delete('/:id', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  const idParse = uuidSchema.safeParse(req.params.id);
  if (!idParse.success) {
    return res.status(400).json({ error: 'Invalid team member ID.' });
  }
  const id = idParse.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const teamRes = await client.query(
      'SELECT id, name, user_id FROM team_members WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (teamRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Team member not found.' });
    }

    const targetRow = teamRes.rows[0];
    const linkedUserId: string | null = targetRow.user_id || null;

    if (linkedUserId) {
      if (linkedUserId === req.user?.id) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'You cannot delete your own account.' });
      }

      const userRes = await client.query(
        'SELECT id, role FROM users WHERE id = $1 FOR UPDATE',
        [linkedUserId]
      );
      if (userRes.rows.length > 0) {
        const targetUser = userRes.rows[0];
        const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
        const targetRank = ROLE_HIERARCHY[targetUser.role] ?? 99;

        if (targetRank >= actorRank) {
          await client.query('ROLLBACK');
          return res.status(403).json({
            error: 'Permission denied. Cannot delete a profile linked to an equal or higher privilege user.',
          });
        }
      }
    }

    await client.query('DELETE FROM team_members WHERE id = $1', [id]);

    // Strictly delete linked user by immutable user_id FK — NEVER by social_links.email
    if (linkedUserId) {
      await client.query('DELETE FROM users WHERE id = $1', [linkedUserId]);
    }

    await client.query('COMMIT');

    await logAudit(req.user, 'DELETE_TEAM_MEMBER', 'team_members', id, req.ip || '127.0.0.1', {
      name: targetRow.name,
      deleted_user_id: linkedUserId,
    });

    return res.json({ message: 'Team member deleted.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ error: 'Failed to delete team member.' });
  } finally {
    client.release();
  }
});

export default router;
