import { Router, Response } from 'express';
import { query } from '../db/index';
import { publicationSchema, uuidSchema } from '../utils/validation';
import {
  authenticateToken,
  logAudit,
  AuthenticatedRequest,
  ROLE_HIERARCHY,
} from '../middleware/auth';

const router = Router();
router.use(authenticateToken);

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { type, status, limit, offset } = req.query;
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];

    let text = 'SELECT * FROM publications WHERE 1=1';
    const params: any[] = [];

    if (!isEditorPlus) {
      if (!req.user?.id || !uuidSchema.safeParse(req.user.id).success) {
        return res.json([]);
      }
      params.push(req.user.id);
      text += ` AND author_id::text = $${params.length}`;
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
    return res.status(500).json({ error: 'Failed to fetch publications.' });
  }
});

router.post('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = publicationSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const item = parseResult.data;

    // 1. Duplicate Title Safety Check
    const existingTitle = await query(
      'SELECT id, title FROM publications WHERE LOWER(TRIM(title)) = LOWER(TRIM($1))',
      [item.title]
    );
    if (existingTitle.rows.length > 0) {
      return res.status(409).json({
        error: `A publication or paper with the title "${existingTitle.rows[0].title}" already exists. Please choose a unique title.`,
      });
    }

    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];

    const finalStatus = isAdminPlus ? (item.status || 'published') : 'pending';
    const authorId = req.user?.id && uuidSchema.safeParse(req.user.id).success ? req.user.id : null;
    const authorName = isEditorPlus
      ? (item.author_name?.trim() || req.user?.name || 'Author')
      : (req.user?.name || 'Member');
    const publishedDate =
      typeof item.published_date === 'string' && item.published_date.trim() !== ''
        ? item.published_date.trim()
        : null;

    const text = `
      INSERT INTO publications (type, title, author_name, co_authors, outlet_name, external_url, published_date, abstract, thumbnail, tags, status, author_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `;
    const params = [
      item.type,
      item.title.trim(),
      authorName,
      item.co_authors || [],
      item.outlet_name || null,
      item.external_url || null,
      publishedDate,
      item.abstract || null,
      item.thumbnail || null,
      item.tags || [],
      finalStatus,
      authorId,
    ];

    let created;
    try {
      const result = await query(text, params);
      created = result.rows[0];
    } catch (dbErr: any) {
      if (dbErr?.code === '23505') {
        return res.status(409).json({ error: 'A publication with this title already exists.' });
      }
      throw dbErr;
    }

    const auditAction = isAdminPlus ? 'CREATE_PUBLICATION' : 'SUBMIT_PENDING_APPROVAL';
    await logAudit(req.user, auditAction, 'publications', created.id, req.ip || '127.0.0.1', {
      title: item.title,
      author: req.user?.name,
      status: finalStatus,
    });

    return res.status(201).json(created);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to create publication.' });
  }
});

router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid publication ID.' });
    }
    const id = idParse.data;

    const existing = await query('SELECT * FROM publications WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Publication not found.' });
    }

    const existingRow = existing.rows[0];
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    const isAdminPlus = actorRank >= ROLE_HIERARCHY['admin'];
    const isEditorPlus = actorRank >= ROLE_HIERARCHY['editor'];
    // Strict author_id ownership check — no display-name fallback
    const isAuthor = Boolean(existingRow.author_id && req.user?.id && String(existingRow.author_id) === req.user.id);

    if (!isEditorPlus && !isAuthor) {
      return res.status(403).json({ error: 'Permission denied. You can only edit your own submitted publications.' });
    }

    const parseResult = publicationSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const item = parseResult.data;

    // 2. Duplicate Title Safety Check on Update
    const duplicateCheck = await query(
      'SELECT id, title FROM publications WHERE LOWER(TRIM(title)) = LOWER(TRIM($1)) AND id != $2',
      [item.title, id]
    );
    if (duplicateCheck.rows.length > 0) {
      return res.status(409).json({
        error: `Another publication with the title "${duplicateCheck.rows[0].title}" already exists. Please choose a unique title.`,
      });
    }

    // 3. Role-Based Status & Re-Moderation Workflow
    let finalStatus = item.status;
    if (!isEditorPlus) {
      finalStatus = 'pending';
    } else if (!isAdminPlus) {
      if (existingRow.status !== 'published' && finalStatus === 'published') {
        finalStatus = 'pending';
      }
    }

    const authorName = isEditorPlus ? (item.author_name?.trim() || existingRow.author_name) : existingRow.author_name;
    const publishedDate =
      typeof item.published_date === 'string' && item.published_date.trim() !== ''
        ? item.published_date.trim()
        : null;

    const text = `
      UPDATE publications
      SET type=$1, title=$2, author_name=$3, co_authors=$4, outlet_name=$5, external_url=$6, published_date=$7, abstract=$8, thumbnail=$9, tags=$10, status=$11, updated_at=NOW()
      WHERE id=$12
      RETURNING *
    `;
    const params = [
      item.type,
      item.title.trim(),
      authorName,
      item.co_authors || [],
      item.outlet_name || null,
      item.external_url || null,
      publishedDate,
      item.abstract || null,
      item.thumbnail || null,
      item.tags || [],
      finalStatus,
      id,
    ];

    const result = await query(text, params);
    const updated = result.rows[0];

    const auditAction =
      !isEditorPlus && existingRow.status === 'published'
        ? 'MEMBER_AMENDED_PUBLISHED_PUBLICATION'
        : 'UPDATE_PUBLICATION';

    await logAudit(req.user, auditAction, 'publications', id, req.ip || '127.0.0.1', {
      title: item.title,
      status: finalStatus,
      previousStatus: existingRow.status,
    });

    return res.json(updated);
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'A publication with this title already exists.' });
    }
    return res.status(500).json({ error: 'Failed to update publication.' });
  }
});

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
      return res.status(400).json({ error: 'Invalid publication ID.' });
    }
    const id = idParse.data;

    const result = await query('DELETE FROM publications WHERE id = $1 RETURNING title', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Publication not found.' });
    }

    await logAudit(req.user, 'DELETE_PUBLICATION', 'publications', id, req.ip || '127.0.0.1', {
      title: result.rows[0].title,
    });

    return res.json({ message: 'Publication deleted.' });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to delete publication.' });
  }
});

/**
 * PUT /api/v1/admin/publications/:id/approve
 * Approve pending publication for release (Admin & Super Admin only)
 */
router.put('/:id/approve', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actorRank = ROLE_HIERARCHY[req.user?.role || ''] ?? 0;
    if (actorRank < ROLE_HIERARCHY['admin']) {
      return res.status(403).json({ error: 'Permission Denied. Only Admins can approve publications.' });
    }

    const idParse = uuidSchema.safeParse(req.params.id);
    if (!idParse.success) {
      return res.status(400).json({ error: 'Invalid publication ID.' });
    }
    const id = idParse.data;

    const result = await query(
      `UPDATE publications SET status = 'published', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Publication not found.' });
    }

    const updated = result.rows[0];
    await logAudit(req.user, 'APPROVE_PUBLICATION', 'publications', id, req.ip || '127.0.0.1', {
      title: updated.title,
    });
    return res.json(updated);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to approve publication.' });
  }
});

export default router;
