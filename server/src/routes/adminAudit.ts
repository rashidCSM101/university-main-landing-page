import { Router, Response } from 'express';
import { query } from '../db/index';
import { authenticateToken, requireRole, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

router.use(authenticateToken);
router.use(requireRole('super_admin'));

/**
 * GET /api/v1/admin/audit-logs
 * Super Admin Audit Trail Viewer
 */
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { action, limit, offset } = req.query;
    let text =
      'SELECT id, user_id, user_email, action, entity, entity_id, ip_address, details, created_at FROM audit_logs WHERE 1=1';
    const params: any[] = [];

    if (typeof action === 'string' && action.trim() !== '' && action.trim() !== 'all') {
      const escapedAction = action.trim().replace(/[\\%_]/g, '\\$&');
      params.push(escapedAction);
      text += ` AND action ILIKE '%' || $${params.length} || '%' ESCAPE '\\'`;
    }

    const rawLimit = typeof limit === 'string' ? parseInt(limit, 10) : 50;
    const rawOffset = typeof offset === 'string' ? parseInt(offset, 10) : 0;
    const parsedLimit = Math.min(Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 50, 1), 200);
    const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);

    text += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parsedLimit, parsedOffset);

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch audit logs.' });
  }
});

export default router;
