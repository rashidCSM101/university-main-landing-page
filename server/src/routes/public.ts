import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db/index';
import { contactInquirySchema } from '../utils/validation';

const router = Router();

// Dedicated rate limiter for public contact inquiries (5 submissions per 15 minutes per IP)
const contactRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many contact inquiries from this IP address. Please try again after 15 minutes.',
  },
});

const DEFAULT_BANNER = {
  is_active: false,
  theme_color: 'red',
  message: 'Emergency Alert: Indus Basin Flash Flood & Precipitation Attribution Study 2026 Released',
  url: '/publications',
  button_text: 'Read Full Report',
};

const PUBLIC_MEDIA_COLUMNS =
  'id, type, title, slug, body, excerpt, external_url, embed_url, cover_image, author_name, co_authors, tags, published_at, created_at, updated_at';

const PUBLIC_PUBLICATION_COLUMNS =
  'id, type, title, author_name, co_authors, outlet_name, external_url, published_date, abstract, thumbnail, tags, created_at, updated_at';

const PUBLIC_PROJECT_COLUMNS =
  'id, title, slug, funder_name, funder_code, region, objectives, activities, services, images, status, start_date, end_date, created_at, updated_at';

const PUBLIC_TEAM_COLUMNS =
  'id, name, slug, role, team, photo, bio, social_links, sort_order, show_on_home';

function parsePagination(
  reqQuery: Request['query'],
  defaultLimit: number,
  maxLimit = 100
): { parsedLimit: number; parsedOffset: number } {
  const rawLimit = typeof reqQuery.limit === 'string' ? parseInt(reqQuery.limit, 10) : defaultLimit;
  const rawOffset = typeof reqQuery.offset === 'string' ? parseInt(reqQuery.offset, 10) : 0;
  const parsedLimit = Math.min(
    Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : defaultLimit, 1),
    maxLimit
  );
  const parsedOffset = Math.max(Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0, 0);
  return { parsedLimit, parsedOffset };
}

function sanitizePublicTeamMember(row: any) {
  let socialLinks: Record<string, any> = {};
  if (typeof row.social_links === 'string') {
    try {
      const parsed = JSON.parse(row.social_links);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        socialLinks = { ...parsed };
      }
    } catch {
      socialLinks = {};
    }
  } else if (row.social_links && typeof row.social_links === 'object' && !Array.isArray(row.social_links)) {
    socialLinks = { ...row.social_links };
  }

  // Never expose private login email on public endpoints
  delete socialLinks.email;

  return {
    ...row,
    social_links: socialLinks,
  };
}

/**
 * GET /api/v1/system/banner
 * Public active emergency alert banner from site_settings (with fallback to legacy system_settings)
 */
router.get('/system/banner', async (req: Request, res: Response) => {
  try {
    let stored: any = null;
    const siteRes = await query("SELECT setting_value FROM site_settings WHERE setting_key = 'emergency_banner' LIMIT 1");
    if (siteRes.rows.length > 0) {
      const raw = siteRes.rows[0].setting_value;
      stored = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } else {
      const sysRes = await query("SELECT value FROM system_settings WHERE key = 'emergency_banner' LIMIT 1");
      if (sysRes.rows.length > 0) {
        const raw = sysRes.rows[0].value;
        stored = typeof raw === 'string' ? JSON.parse(raw) : raw;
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
    return res.json(DEFAULT_BANNER);
  }
});

/**
 * POST /api/v1/contact
 * Public contact inquiry submission (rate-limited + Zod validated)
 */
router.post('/contact', contactRateLimiter, async (req: Request, res: Response) => {
  try {
    const parseResult = contactInquirySchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: parseResult.error.issues[0]?.message || 'Validation failed',
        details: parseResult.error.issues,
      });
    }

    const inquiry = parseResult.data;
    const ipAddress = (req.ip || '').slice(0, 64) || null;

    await query(
      `INSERT INTO contact_inquiries (name, email, subject, organization, phone, message, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        inquiry.name,
        inquiry.email.toLowerCase(),
        inquiry.subject || 'General Inquiry',
        inquiry.organization || null,
        inquiry.phone || null,
        inquiry.message,
        ipAddress,
      ]
    );

    return res.status(201).json({ message: 'Inquiry received successfully.' });
  } catch (error) {
    return res.status(500).json({ error: 'Failed to submit contact inquiry.' });
  }
});

/**
 * GET /api/v1/media
 * Fetch Published Blogs & Media Items
 */
router.get('/media', async (req: Request, res: Response) => {
  try {
    const rawType =
      typeof req.query.type === 'string'
        ? req.query.type.trim()
        : typeof req.query.category === 'string'
          ? req.query.category.trim()
          : '';
    const { parsedLimit, parsedOffset } = parsePagination(req.query, 20, 100);

    let text = `SELECT ${PUBLIC_MEDIA_COLUMNS} FROM media_items WHERE status = $1`;
    const params: any[] = ['published'];

    if (rawType) {
      params.push(rawType);
      text += ` AND type = $${params.length}`;
    }

    text += ` ORDER BY published_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parsedLimit, parsedOffset);

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch media items.' });
  }
});

/**
 * GET /api/v1/media/:identifier
 * Fetch Single Published Media Item by Slug or UUID ID (explicit public columns, omitting author_id)
 */
router.get('/media/:identifier', async (req: Request, res: Response) => {
  try {
    const { identifier } = req.params;
    const result = await query(
      `SELECT ${PUBLIC_MEDIA_COLUMNS} FROM media_items WHERE (slug = $1 OR id::text = $1) AND status = $2`,
      [identifier, 'published']
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Content not found.' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch content.' });
  }
});

/**
 * GET /api/v1/publications
 * Fetch Published Publications & Reports
 */
router.get('/publications', async (req: Request, res: Response) => {
  try {
    const rawType =
      typeof req.query.type === 'string'
        ? req.query.type.trim()
        : typeof req.query.category === 'string'
          ? req.query.category.trim()
          : '';
    const { parsedLimit, parsedOffset } = parsePagination(req.query, 50, 100);

    let text = `SELECT ${PUBLIC_PUBLICATION_COLUMNS} FROM publications WHERE status = $1`;
    const params: any[] = ['published'];

    if (rawType) {
      params.push(rawType);
      text += ` AND type = $${params.length}`;
    }

    text += ` ORDER BY published_date DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parsedLimit, parsedOffset);

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch publications.' });
  }
});

/**
 * GET /api/v1/publications/:identifier
 * Fetch Single Published Publication by ID (explicit public columns, omitting author_id)
 */
router.get('/publications/:identifier', async (req: Request, res: Response) => {
  try {
    const { identifier } = req.params;
    const result = await query(
      `SELECT ${PUBLIC_PUBLICATION_COLUMNS} FROM publications WHERE id::text = $1 AND status = $2`,
      [identifier, 'published']
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Publication not found.' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch publication.' });
  }
});

/**
 * GET /api/v1/projects
 * Fetch Climate Projects
 */
router.get('/projects', async (req: Request, res: Response) => {
  try {
    const { parsedLimit, parsedOffset } = parsePagination(req.query, 50, 100);
    const result = await query(
      `SELECT ${PUBLIC_PROJECT_COLUMNS} FROM projects ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [parsedLimit, parsedOffset]
    );
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch projects.' });
  }
});

/**
 * GET /api/v1/projects/:identifier
 * Fetch Single Climate Project by ID or Slug
 */
router.get('/projects/:identifier', async (req: Request, res: Response) => {
  try {
    const { identifier } = req.params;
    const result = await query(
      `SELECT ${PUBLIC_PROJECT_COLUMNS} FROM projects WHERE (id::text = $1 OR slug = $1)`,
      [identifier]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Project not found.' });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch project.' });
  }
});

/**
 * GET /api/v1/team
 * Fetch Active Team Members (strips private login email from social_links)
 */
router.get('/team', async (req: Request, res: Response) => {
  try {
    const homeFlag = typeof req.query.home === 'string' ? req.query.home : '';

    if (homeFlag === 'true') {
      const homeResult = await query(
        `SELECT ${PUBLIC_TEAM_COLUMNS} FROM team_members WHERE is_active = TRUE AND show_on_home = TRUE ORDER BY sort_order ASC, name ASC LIMIT 4`
      );
      if (homeResult.rows.length > 0) {
        return res.json(homeResult.rows.map(sanitizePublicTeamMember));
      }
      const fallbackResult = await query(
        `SELECT ${PUBLIC_TEAM_COLUMNS} FROM team_members WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC LIMIT 4`
      );
      return res.json(fallbackResult.rows.map(sanitizePublicTeamMember));
    }

    const { parsedLimit, parsedOffset } = parsePagination(req.query, 50, 100);
    const result = await query(
      `SELECT ${PUBLIC_TEAM_COLUMNS} FROM team_members WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC LIMIT $1 OFFSET $2`,
      [parsedLimit, parsedOffset]
    );
    return res.json(result.rows.map(sanitizePublicTeamMember));
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch team members.' });
  }
});

/**
 * GET /api/v1/team/:identifier
 * Fetch Single Active Team Member by ID or Slug (strips private login email from social_links)
 */
router.get('/team/:identifier', async (req: Request, res: Response) => {
  try {
    const { identifier } = req.params;
    const result = await query(
      `SELECT ${PUBLIC_TEAM_COLUMNS} FROM team_members WHERE (id::text = $1 OR slug = $1) AND is_active = TRUE`,
      [identifier]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Team member not found.' });
    }

    return res.json(sanitizePublicTeamMember(result.rows[0]));
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch team member.' });
  }
});

/**
 * GET /api/v1/tools
 * Fetch Active Public Sector Tools
 */
router.get('/tools', async (req: Request, res: Response) => {
  try {
    const rawSector =
      typeof req.query.sector === 'string'
        ? req.query.sector.trim()
        : typeof req.query.category === 'string'
          ? req.query.category.trim()
          : '';
    const { parsedLimit, parsedOffset } = parsePagination(req.query, 50, 100);

    let text =
      'SELECT id, title, sector, description, external_url, thumbnail, sort_order, is_active FROM tools WHERE is_active = TRUE';
    const params: any[] = [];

    if (rawSector) {
      params.push(rawSector);
      text += ` AND LOWER(sector) = LOWER($${params.length})`;
    }

    text += ` ORDER BY sort_order ASC, title ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parsedLimit, parsedOffset);

    const result = await query(text, params);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: 'Failed to fetch tools.' });
  }
});

/**
 * GET /api/v1/stats
 * Dynamic Homepage Hero Statistics & Accurate Entity Counts
 * Uses actual valid mediaItemSchema types: 'blog', 'documentary', 'podcast', 'talkshow', 'print'
 */
router.get('/stats', async (req: Request, res: Response) => {
  try {
    let customList: any = null;
    try {
      const setRes = await query("SELECT setting_value FROM site_settings WHERE setting_key = 'hero_stats_list' LIMIT 1");
      if (setRes.rows.length > 0) {
        customList =
          typeof setRes.rows[0].setting_value === 'string'
            ? JSON.parse(setRes.rows[0].setting_value)
            : setRes.rows[0].setting_value;
      }
    } catch {
      customList = null;
    }

    const [mediaRes, pubRes, projRes, teamRes, toolsRes] = await Promise.all([
      query(`
        SELECT
          COUNT(*) FILTER (WHERE type = 'blog') AS blogs,
          COUNT(*) FILTER (WHERE type IN ('documentary', 'talkshow')) AS documentaries,
          COUNT(*) FILTER (WHERE type = 'podcast') AS podcasts,
          COUNT(*) FILTER (WHERE type = 'print') AS print_media,
          COUNT(*) FILTER (WHERE type IN ('podcast', 'print')) AS print_and_podcasts
        FROM media_items
        WHERE status = 'published'
      `),
      query("SELECT COUNT(*) AS count FROM publications WHERE status = 'published'"),
      query("SELECT COUNT(*) AS projects, COUNT(DISTINCT NULLIF(TRIM(funder_name), '')) AS funders FROM projects"),
      query('SELECT COUNT(*) AS count FROM team_members WHERE is_active = TRUE'),
      query('SELECT COUNT(*) AS count FROM tools WHERE is_active = TRUE'),
    ]);

    const blogCount = parseInt(mediaRes.rows[0]?.blogs || '0', 10);
    const docCount = parseInt(mediaRes.rows[0]?.documentaries || '0', 10);
    const podcastCount = parseInt(mediaRes.rows[0]?.podcasts || '0', 10);
    const printCount = parseInt(mediaRes.rows[0]?.print_media || '0', 10);
    const printPodcastCount = parseInt(mediaRes.rows[0]?.print_and_podcasts || '0', 10);
    const pubCount = parseInt(pubRes.rows[0]?.count || '0', 10);
    const projectCount = parseInt(projRes.rows[0]?.projects || '0', 10);
    const funderCount = parseInt(projRes.rows[0]?.funders || '0', 10);
    const teamCount = parseInt(teamRes.rows[0]?.count || '0', 10);
    const toolCount = parseInt(toolsRes.rows[0]?.count || '0', 10);

    const defaultStats = [
      { value: pubCount > 0 ? `${pubCount}` : '23', label: 'Publications' },
      { value: blogCount > 0 ? `${blogCount}+` : '25+', label: 'Blogs' },
      {
        value: printPodcastCount > 0 ? `${printPodcastCount}+` : projectCount > 0 ? `${projectCount}+` : '8+',
        label: printPodcastCount > 0 ? 'Print & Podcasts' : 'Projects',
      },
      { value: docCount > 0 ? `${docCount}+` : '20+', label: 'Documentaries & Talk shows' },
    ];

    return res.json({
      blogs: blogCount,
      documentaries: docCount,
      podcasts: podcastCount,
      print: printCount,
      publications: pubCount,
      projects: projectCount,
      team: teamCount,
      tools: toolCount,
      funders: funderCount,
      stats: Array.isArray(customList) && customList.length > 0 ? customList : defaultStats,
    });
  } catch (error) {
    return res.json({
      blogs: 0,
      documentaries: 0,
      podcasts: 0,
      print: 0,
      publications: 0,
      projects: 0,
      team: 0,
      tools: 0,
      funders: 0,
      stats: [
        { value: '23', label: 'Publications' },
        { value: '25+', label: 'Blogs' },
        { value: '8+', label: 'Projects' },
        { value: '20+', label: 'Documentaries & Talk shows' },
      ],
    });
  }
});

export default router;
