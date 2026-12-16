import { Router, Response } from 'express';
import { query } from '../db/index';
import { mediaItemSchema, uuidSchema } from '../utils/validation';
import {
  authenticateToken,
  logAudit,
  AuthenticatedRequest,
  ROLE_HIERARCHY,
} from '../middleware/auth';

const router = Router();

// Protect all routes with JWT authentication
router.use(authenticateToken);

/**
 * GET /api/v1/admin/media
 * List media items (members only see their own authored items; editor/admin/super_admin can review all)
 */
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { type, status, limit, offset } = req.query;
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];

    let text = 'SELECT * FROM media_items WHERE 1=1';
    const params: any[] = [];

    if (!isEditorPlus) {
      if (!req.user?.id || !uuidSchema.safeParse(req.user.id).success) {
        return res.json([]);
      }
      params.push(req.user.id);
      text += ` AND author_id = $${params.length}`;
    }

    if (typeof type === 'string' && type.trim() !== '') {
      params.push(type.trim());
      text += ` AND type = $${params.length}`;
    }

    if (typeof status === 'string' && status.trim() !== '') {
      params.push(status.trim());
      text += ` AND status = $${params.length}`;
    }

    const rawLimit = typeof limit === 'string' ? parseInt(limit, 10) : 200;
    const rawOffset = typeof offset === 'string' ? parseInt(offset, 10) : 0;
    const parsedLimit = Math.min(Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 200, 1), 500);
    const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);

    params.push(parsedLimit, parsedOffset);
    text += ` ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch media items.' });
  }
});

/**
 * POST /api/v1/admin/media
 * Create new media item / blog
 */
router.post('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = mediaItemSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const item = parseResult.data;

    // 1. Duplicate Title Safety Check (Case-insensitive & Trimmed)
    const existingTitle = await query(
      'SELECT id, title FROM media_items WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))',
      [item.title]
    );
    if (existingTitle.rows.length > 0) {
      return res.status(409).json({
        error: `A media post with the title "${existingTitle.rows[0].title}" already exists. Please choose a unique title.`,
      });
    }

    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];

    const finalStatus = isAdminPlus ? (item.status || 'published') : 'pending';
    const publishedAt = finalStatus === 'published' ? new Date() : null;
    const authorId = req.user?.id && uuidSchema.safeParse(req.user.id).success ? req.user.id : null;
    const authorName = isEditorPlus
      ? (item.author_name?.trim() || req.user?.name || 'Author')
      : (req.user?.name || 'Member');

    const text = `
      INSERT INTO media_items (type, title, slug, body, excerpt, external_url, embed_url, cover_image, author_name, co_authors, author_id, tags, status, published_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING *
    `;
    const params = [
      item.type,
      item.title.trim(),
      item.slug.trim(),
      item.body || null,
      item.excerpt || null,
      item.external_url || null,
      item.embed_url || null,
      item.cover_image || null,
      authorName,
      item.co_authors || [],
      authorId,
      item.tags || [],
      finalStatus,
      publishedAt,
    ];

    let created;
    try {
      const result = await query(text, params);
      created = result.rows[0];
    } catch (dbErr: any) {
      if (dbErr?.code === '23505') {
        return res.status(409).json({ error: 'A media item with this title or slug already exists.' });
      }
      throw dbErr;
    }

    const auditAction = isAdminPlus ? 'CREATE_MEDIA' : 'SUBMIT_PENDING_APPROVAL';
    await logAudit(req.user, auditAction, 'media_items', created.id, req.ip || '127.0.0.1', {
      title: item.title,
      author: req.user?.name,
      status: finalStatus,
    });

    return res.status(201).json(created);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to create media item.' });
  }
});

/**
 * PUT /api/v1/admin/media/:id
 * Update media item / blog
 */
router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid media item ID.' });
    }
    const id = idParse.data;

    const parseResult = mediaItemSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const existing = await query('SELECT * FROM media_items WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Media item not found.' });
    }

    const existingRow = existing.rows[0];
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];
    // Strict author_id ownership check — no display-name fallback
    const isAuthor = Boolean(existingRow.author_id && req.user?.id && existingRow.author_id === req.user.id);

    if (!isEditorPlus && !isAuthor) {
      return res.status(403).json({ error: 'Forbidden. You can only edit your own submitted content.' });
    }

    const item = parseResult.data;

    // 2. Duplicate Title Safety Check on Update
    const duplicateCheck = await query(
      'SELECT id, title FROM media_items WHERE LOWER(TRIM(title)) = LOWER(TRIM($1)) AND id != $2',
      [item.title, id]
    );
    if (duplicateCheck.rows.length > 0) {
      return res.status(409).json({
        error: `Another media post with the title "${duplicateCheck.rows[0].title}" already exists. Please choose a unique title.`,
      });
    }

    // 3. Role-Based Status & Re-Moderation Workflow
    let finalStatus = item.status;
    let publishedAt = existingRow.published_at;

    if (!isEditorPlus) {
      // Member edits always revert to pending for Admin approval
      finalStatus = 'pending';
      publishedAt = null;
    } else if (!isAdminPlus) {
      // Editors can edit/review items, but cannot self-approve unapproved items to published
      if (existingRow.status !== 'published' && finalStatus === 'published') {
        finalStatus = 'pending';
        publishedAt = null;
      }
    } else {
      if (item.status === 'published' && !existingRow.published_at) {
        publishedAt = new Date();
      }
    }

    const authorName = isEditorPlus ? (item.author_name?.trim() || existingRow.author_name) : existingRow.author_name;

    const text = `
      UPDATE media_items
      SET type=$1, title=$2, slug=$3, body=$4, excerpt=$5, external_url=$6, embed_url=$7, cover_image=$8, author_name=$9, co_authors=$10, tags=$11, status=$12, published_at=$13, updated_at=NOW()
      WHERE id=$14
      RETURNING *
    `;
    const params = [
      item.type,
      item.title.trim(),
      item.slug.trim(),
      item.body || null,
      item.excerpt || null,
      item.external_url || null,
      item.embed_url || null,
      item.cover_image || null,
      authorName,
      item.co_authors || existingRow.co_authors || [],
      item.tags || [],
      finalStatus,
      publishedAt,
      id,
    ];

    const result = await query(text, params);
    const updated = result.rows[0];

    const auditAction =
      !isEditorPlus && existingRow.status === 'published'
        ? 'MEMBER_AMENDED_PUBLISHED_CONTENT'
        : 'UPDATE_MEDIA';

    await logAudit(req.user, auditAction, 'media_items', id, req.ip || '127.0.0.1', {
      title: item.title,
      status: finalStatus,
      previousStatus: existingRow.status,
    });

    return res.json(updated);
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'A media item with this title or slug already exists.' });
    }
    return res.status(500).json({ error: 'Failed to update media item.' });
  }
});

/**
 * DELETE /api/v1/admin/media/:id
 * Delete media item / blog (Admin & Super Admin only)
 */
router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    if (actorRank < ROLE_HIERARCHY['admin']) {
      return res.status(403).json({
        error: 'Permission denied. Only Admin or Super Admin can delete content.',
      });
    }

    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid media item ID.' });
    }
    const id = idParse.data;

    const existing = await query('SELECT id, title FROM media_items WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Media item not found.' });
    }

    await query('DELETE FROM media_items WHERE id = $1', [id]);
    await logAudit(req.user, 'DELETE_MEDIA', 'media_items', id, req.ip || '127.0.0.1', {
      title: existing.rows[0].title,
    });

    return res.json({ message: 'Media item deleted successfully.' });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to delete media item.' });
  }
});

/**
 * PUT /api/v1/admin/media/:id/approve
 * Approve pending post for publication (Admin & Super Admin only)
 */
router.put('/:id/approve', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    if (actorRank < ROLE_HIERARCHY['admin']) {
      return res.status(403).json({ error: 'Permission Denied. Only Admins can approve posts.' });
    }

    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid media item ID.' });
    }
    const id = idParse.data;

    const result = await query(
      `UPDATE media_items SET status = 'published', published_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Media item not found.' });
    }

    const updated = result.rows[0];
    await logAudit(req.user, 'APPROVE_POST', 'media_items', id, req.ip || '127.0.0.1', {
      title: updated.title,
    });
    return res.json(updated);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to approve media post.' });
  }
});

export default router;
