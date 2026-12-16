import { Router, Response } from 'express';
import { query } from '../db/index';
import { authenticateToken, requireRole, logAudit, AuthenticatedRequest } from '../middleware/auth';
import { bannerSchema, siteSettingsSchema } from '../utils/validation';

const router = Router();

// Protect all admin system endpoints with JWT authentication
router.use(authenticateToken);

const DEFAULT_BANNER = {
  is_active: false,
  theme_color: 'red',
  message: 'Emergency Alert: Indus Basin Flash Flood & Precipitation Attribution Study 2026 Released',
  url: '/publications',
  button_text: 'Read Full Report',
};

function parseJsonValue(raw: unknown): any {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw;
}

/**
 * GET /api/v1/admin/system/banner
 * Admin view of emergency banner settings
 */
router.get('/banner', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    let stored: any = null;
    const siteRes = await query("SELECT setting_value FROM site_settings WHERE setting_key = 'emergency_banner' LIMIT 1");
    if (siteRes.rows.length > 0) {
      stored = parseJsonValue(siteRes.rows[0].setting_value);
    } else {
      const sysRes = await query("SELECT value FROM system_settings WHERE key = 'emergency_banner' LIMIT 1");
      if (sysRes.rows.length > 0) {
        stored = parseJsonValue(sysRes.rows[0].value);
      }
    }

    if (!stored || typeof stored !== 'object') {
      return res.json(DEFAULT_BANNER);
    }

    return res.json({
      is_active: Boolean(stored.is_active),
      theme_color: typeof stored.theme_color === 'string' ? stored.theme_color : 'red',
      message: typeof stored.message === 'string' ? stored.message : DEFAULT_BANNER.message,
      url: typeof stored.url === 'string' ? stored.url : '/publications',
      button_text:
        typeof stored.button_text === 'string'
          ? stored.button_text
          : typeof stored.label === 'string'
            ? stored.label
            : 'Read Full Report',
    });
  } catch {
    return res.status(500).json({ error: 'Failed to fetch banner settings.' });
  }
});

/**
 * GET /api/v1/admin/system/audit
 * Fetch real-time security audit trail (supports ?action=, ?limit=, ?offset=)
 */
router.get('/audit', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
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

    const rawLimit = typeof limit === 'string' ? parseInt(limit, 10) : 100;
    const rawOffset = typeof offset === 'string' ? parseInt(offset, 10) : 0;
    const parsedLimit = Math.min(Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 100, 1), 200);
    const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);

    text += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parsedLimit, parsedOffset);

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch audit trail logs.' });
  }
});

/**
 * GET /api/v1/admin/system/health
 * System health, DB connection check, and platform counts
 */
router.get('/health', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const startTime = Date.now();
    await query('SELECT 1');
    const latency = Date.now() - startTime;

    const [usersCount, mediaCount, pubCount, projCount] = await Promise.all([
      query('SELECT COUNT(*) FROM users'),
      query('SELECT COUNT(*) FROM media_items'),
      query('SELECT COUNT(*) FROM publications'),
      query('SELECT COUNT(*) FROM projects'),
    ]);

    return res.json({
      status: 'operational',
      db_status: 'connected',
      latency_ms: latency,
      uptime_seconds: process.uptime(),
      counts: {
        users: parseInt(usersCount.rows[0].count, 10),
        media: parseInt(mediaCount.rows[0].count, 10),
        publications: parseInt(pubCount.rows[0].count, 10),
        projects: parseInt(projCount.rows[0].count, 10),
      },
    });
  } catch (error) {
    return res.status(500).json({ status: 'degraded', db_status: 'disconnected', error: 'Database health check failed' });
  }
});

/**
 * GET /api/v1/admin/system/backup
 * Streamed JSON database snapshot export (bounded batch memory + Cache-Control: no-store)
 */
router.get('/backup', requireRole('super_admin'), async (req: AuthenticatedRequest, res: Response) => {
  const BACKUP_TABLES: Array<{ name: string; selectSql: string }> = [
    {
      name: 'users',
      selectSql:
        'SELECT id, name, email, role, is_active, must_change_password, last_login, created_at, updated_at FROM users ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
    {
      name: 'media_items',
      selectSql: 'SELECT * FROM media_items ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
    {
      name: 'publications',
      selectSql: 'SELECT * FROM publications ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
    {
      name: 'projects',
      selectSql: 'SELECT * FROM projects ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
    {
      name: 'team_members',
      selectSql: 'SELECT * FROM team_members ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
    {
      name: 'tools',
      selectSql: 'SELECT * FROM tools ORDER BY id ASC LIMIT $1 OFFSET $2',
    },
  ];

  const BATCH_SIZE = 200;

  try {
    // Verify DB is reachable and record audit event before starting stream
    await query('SELECT 1');
    await logAudit(req.user, 'EXPORT_DB_BACKUP', 'system', 'all', req.ip || '127.0.0.1');

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=wenclims_db_backup_${Date.now()}.json`);

    res.write(
      `{"version":"1.0","exported_at":${JSON.stringify(new Date().toISOString())},"exported_by":${JSON.stringify(
        req.user?.email || null
      )},"tables":{`
    );

    for (let tIdx = 0; tIdx < BACKUP_TABLES.length; tIdx++) {
      const table = BACKUP_TABLES[tIdx];
      if (tIdx > 0) res.write(',');
      res.write(`${JSON.stringify(table.name)}:[`);

      let offset = 0;
      let isFirstRow = true;

      while (true) {
        const batch = await query(table.selectSql, [BATCH_SIZE, offset]);
        if (batch.rows.length === 0) break;

        for (const row of batch.rows) {
          if (!isFirstRow) res.write(',');
          res.write(JSON.stringify(row));
          isFirstRow = false;
        }

        if (batch.rows.length < BATCH_SIZE) break;
        offset += BATCH_SIZE;
      }

      res.write(']');
    }

    res.write('}}');
    return res.end();
  } catch (error) {
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Failed to generate database backup snapshot.' });
    }
    return res.end();
  }
});

/**
 * PUT /api/v1/admin/system/banner
 * Update live Emergency Alert Banner text & settings (validated via bannerSchema)
 */
router.put('/banner', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = bannerSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const data = parseResult.data;
    const payload = {
      is_active: data.is_active,
      theme_color: data.theme_color || 'red',
      message: data.message,
      url: data.url ?? '',
      button_text: data.button_text || data.label || 'Read Full Report',
    };

    const serialized = JSON.stringify(payload);

    // Keep site_settings and legacy system_settings synchronized
    await query(
      `INSERT INTO site_settings (setting_key, setting_value, updated_at)
       VALUES ('emergency_banner', $1, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1, updated_at = NOW()`,
      [serialized]
    );
    await query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('emergency_banner', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [serialized]
    );

    await logAudit(req.user, 'UPDATE_EMERGENCY_BANNER', 'system', 'emergency_banner', req.ip || '127.0.0.1', payload);

    return res.json(payload);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to update emergency banner settings.' });
  }
});

/**
 * GET /api/v1/admin/system/settings
 * Fetch stored Site Settings & Hero Stat Bar custom overrides (Admin & Super Admin only)
 */
router.get('/settings', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await query('SELECT setting_key, setting_value FROM site_settings');
    const settingsMap: Record<string, any> = {};
    for (const r of result.rows) {
      settingsMap[r.setting_key] = parseJsonValue(r.setting_value);
    }

    return res.json(settingsMap);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch site settings.' });
  }
});

/**
 * PUT /api/v1/admin/system/settings
 * Update stored Site Settings & Hero Stat Bar custom overrides (validated via siteSettingsSchema)
 */
router.put('/settings', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parseResult = siteSettingsSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Validation failed', details: parseResult.error.issues });
    }

    const { hero_stats, hero_stats_list, general_settings } = parseResult.data;

    if (hero_stats_list !== undefined) {
      await query(
        `INSERT INTO site_settings (setting_key, setting_value, updated_at)
         VALUES ('hero_stats_list', $1, NOW())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1, updated_at = NOW()`,
        [JSON.stringify(hero_stats_list)]
      );
    }

    if (hero_stats !== undefined) {
      await query(
        `INSERT INTO site_settings (setting_key, setting_value, updated_at)
         VALUES ('hero_stats', $1, NOW())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1, updated_at = NOW()`,
        [JSON.stringify(hero_stats)]
      );
    }

    if (general_settings !== undefined) {
      await query(
        `INSERT INTO site_settings (setting_key, setting_value, updated_at)
         VALUES ('general_settings', $1, NOW())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1, updated_at = NOW()`,
        [JSON.stringify(general_settings)]
      );
    }

    await logAudit(req.user, 'UPDATE_SITE_SETTINGS', 'system', 'site_settings', req.ip || '127.0.0.1');
    return res.json({ message: 'Site settings saved successfully.' });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to save site settings.' });
  }
});

export default router;
