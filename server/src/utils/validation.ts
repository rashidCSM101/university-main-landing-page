import { z } from 'zod';

// ─────────────────────────────────────────────
// Shared Helpers
// ─────────────────────────────────────────────

/** Maximum Base64 image payload size: 4 MB (≈ 5,592,405 Base64 chars) */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_BASE64_CHARS = Math.ceil((MAX_IMAGE_BYTES / 3) * 4);
const RASTER_DATA_URI_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const DANGEROUS_SCHEME_REGEX = /^[\s\u0000-\u001f]*(javascript|data|vbscript|file|blob)\s*:/i;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeRelativeAssetPath(value: string): boolean {
  if (!value.startsWith('/assets/') && !value.startsWith('/uploads/')) {
    return false;
  }
  if (value.startsWith('//') || value.includes('..') || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  return true;
}

function isSafeBannerUrl(value: string): boolean {
  if (value.startsWith('/')) {
    if (value.startsWith('//') || value.includes('..') || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) {
      return false;
    }
    return true;
  }
  return isValidHttpUrl(value);
}

/** UUID v1-v5 / standard UUID parameter validator */
export const uuidSchema = z.string().uuid('Invalid UUID identifier.');

/**
 * Zod refinement for image fields: allows ONLY:
 *  - empty string / null / undefined
 *  - valid http:// or https:// URL
 *  - safe relative asset path (/assets/... or /uploads/... without .. or //)
 *  - raster Base64 data URI (png, jpeg, jpg, webp, gif) <= 4 MB
 * Defaults to false (rejects javascript:, data:text/html, image/svg+xml, blob:, etc.).
 */
export const imageField = z
  .string()
  .optional()
  .nullable()
  .refine(
    (val) => {
      if (val === undefined || val === null) return true;
      const trimmed = val.trim();
      if (trimmed === '') return true;

      if (isValidHttpUrl(trimmed)) return true;
      if (isSafeRelativeAssetPath(trimmed)) return true;

      const match = RASTER_DATA_URI_REGEX.exec(trimmed);
      if (match) {
        const base64Part = match[2] || '';
        return base64Part.length <= MAX_BASE64_CHARS;
      }

      return false;
    },
    {
      message:
        'Image must be a valid http(s):// URL, safe /assets/ or /uploads/ path, or raster image data URI (PNG/JPEG/WebP/GIF) up to 4 MB.',
    }
  );

/** Validates a required http:// or https:// URL */
const requiredHttpUrl = z
  .string()
  .trim()
  .min(1, 'External URL is required.')
  .max(2000, 'URL is too long.')
  .refine((val) => isValidHttpUrl(val), {
    message: 'Must be a valid http:// or https:// URL.',
  });

/** Validates an optional URL field — allows empty string, null, or valid http/https URL */
const optionalUrl = z
  .string()
  .optional()
  .nullable()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      return isValidHttpUrl(val.trim());
    },
    { message: 'Must be a valid http:// or https:// URL.' }
  )
  .or(z.literal(''));

/** Validates an optional ISO 8601 date string (YYYY-MM-DD or full ISO timestamp) */
const optionalDate = z
  .string()
  .optional()
  .nullable()
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      const d = new Date(val);
      return !isNaN(d.getTime());
    },
    { message: 'Must be a valid date (e.g. 2024-01-15).' }
  )
  .or(z.literal(''));

// ─────────────────────────────────────────────
// Auth & Password Validation Schemas
// ─────────────────────────────────────────────
export const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address format').max(255),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters long')
    .max(128, 'Password must not exceed 128 characters'),
  totp: z.string().trim().max(16).optional(),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Current password is required').max(72, 'Password must not exceed 72 characters'),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(72, 'Password must not exceed 72 characters'),
});

// ─────────────────────────────────────────────
// Media / Blog Item Validation Schema
// ─────────────────────────────────────────────
export const mediaItemSchema = z.object({
  type: z.enum(['blog', 'documentary', 'podcast', 'talkshow', 'print']),
  title: z.string().min(1, 'Title is required').max(500, 'Title must be under 500 characters'),
  slug: z.string().min(1, 'Slug is required').max(300, 'Slug must be under 300 characters'),
  body: z.string().max(200000, 'Body content is too large (max 200,000 characters)').optional(),
  excerpt: z.string().max(2000, 'Excerpt must be under 2,000 characters').optional(),
  external_url: optionalUrl,
  embed_url: optionalUrl,
  cover_image: imageField,
  author_name: z.string().max(200, 'Author name too long').optional(),
  co_authors: z.array(z.string().max(200)).max(50, 'Maximum 50 co-authors').optional(),
  tags: z.array(z.string().max(50)).max(20, 'Maximum 20 tags allowed').optional(),
  status: z.enum(['draft', 'pending', 'published']).default('published'),
});

// ─────────────────────────────────────────────
// Publication Validation Schema
// ─────────────────────────────────────────────
export const publicationSchema = z.object({
  type: z.enum(['peer-reviewed', 'report']).default('peer-reviewed'),
  title: z.string().min(3, 'Title is required').max(500, 'Title must be under 500 characters'),
  author_name: z.string().max(200, 'Author name too long').optional().nullable(),
  co_authors: z.array(z.string().max(200)).max(50, 'Maximum 50 co-authors').optional(),
  outlet_name: z.string().max(300, 'Outlet name too long').optional().nullable(),
  external_url: optionalUrl,
  published_date: optionalDate,
  abstract: z.string().max(10000, 'Abstract must be under 10,000 characters').optional().nullable(),
  thumbnail: imageField,
  tags: z.array(z.string().max(50)).max(20, 'Maximum 20 tags allowed').optional(),
  status: z.enum(['draft', 'pending', 'published']).default('published'),
});

// ─────────────────────────────────────────────
// Project Validation Schema (with cross-field date constraint)
// ─────────────────────────────────────────────
export const projectSchema = z
  .object({
    title: z.string().min(3, 'Project title is required').max(500, 'Title must be under 500 characters'),
    slug: z.string().min(3, 'Project slug is required').max(300, 'Slug must be under 300 characters'),
    funder_name: z.string().max(300, 'Funder name too long').optional().nullable(),
    funder_code: z.string().max(100, 'Funder code too long').optional().nullable(),
    region: z.string().max(200, 'Region too long').optional().nullable(),
    objectives: z.array(z.string().max(1000)).max(50).optional(),
    activities: z.array(z.string().max(1000)).max(50).optional(),
    services: z.array(z.string().max(1000)).max(50).optional(),
    images: z
      .array(imageField)
      .max(20, 'Maximum 20 project images allowed')
      .optional(),
    status: z.string().default('active'),
    start_date: optionalDate,
    end_date: optionalDate,
  })
  .superRefine((data, ctx) => {
    if (data.start_date && data.end_date) {
      const start = new Date(data.start_date);
      const end = new Date(data.end_date);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end < start) {
        ctx.addIssue({
          code: 'custom',
          path: ['end_date'],
          message: 'End date must be on or after the start date.',
        });
      }
    }
  });

// ─────────────────────────────────────────────
// Team Member Validation Schema
// ─────────────────────────────────────────────
const URL_SOCIAL_KEYS = new Set([
  'linkedin',
  'twitter',
  'x',
  'github',
  'google_scholar',
  'scholar',
  'researchgate',
  'website',
  'orcid',
  'url',
  'youtube',
  'facebook',
  'instagram',
]);

const emailValidator = z.string().email();

const socialLinksSchema = z
  .record(
    z.string().max(64),
    z.union([z.string().max(1000), z.number().finite(), z.boolean(), z.null()])
  )
  .superRefine((links, ctx) => {
    const entries = Object.entries(links);
    if (entries.length > 25) {
      ctx.addIssue({
        code: 'custom',
        message: 'Too many social_links fields (maximum 25).',
      });
      return;
    }

    for (const [key, rawVal] of entries) {
      if (typeof rawVal !== 'string') continue;
      const trimmed = rawVal.trim();
      if (trimmed === '') continue;

      if (DANGEROUS_SCHEME_REGEX.test(trimmed) || trimmed.startsWith('//')) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `Unsafe URL scheme or protocol-relative link in social_links.${key}.`,
        });
        continue;
      }

      const lowerKey = key.toLowerCase();
      if (lowerKey === 'email') {
        const candidateEmail = trimmed.toLowerCase().startsWith('mailto:')
          ? trimmed.slice(7).trim()
          : trimmed;
        if (!emailValidator.safeParse(candidateEmail).success) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Invalid email address in social_links.email.',
          });
        }
      } else if (URL_SOCIAL_KEYS.has(lowerKey) || lowerKey.endsWith('_url') || lowerKey.endsWith('url')) {
        if (!isValidHttpUrl(trimmed)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `social_links.${key} must be a valid http:// or https:// URL.`,
          });
        }
      } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        // Any arbitrary key looking like a URI must only use http://, https://, or mailto:
        if (!isValidHttpUrl(trimmed) && !trimmed.toLowerCase().startsWith('mailto:')) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `Disallowed URI scheme in social_links.${key}.`,
          });
        }
      }
    }
  });

export const teamMemberSchema = z.object({
  name: z.string().min(2, 'Name is required').max(200, 'Name too long'),
  slug: z.string().min(1, 'Slug is required').max(200, 'Slug too long'),
  role: z.string().max(200, 'Role too long').optional().nullable().or(z.literal('')),
  team: z.string().max(200, 'Team too long').optional().nullable().or(z.literal('')),
  photo: imageField,
  bio: z.string().max(5000, 'Bio must be under 5,000 characters').optional().nullable().or(z.literal('')),
  social_links: socialLinksSchema.optional().nullable(),
  sort_order: z.number().int().optional().nullable(),
  show_on_home: z.boolean().default(false),
  is_active: z.boolean().default(true),
});

// ─────────────────────────────────────────────
// Tool Validation Schema
// ─────────────────────────────────────────────
export const toolSchema = z.object({
  title: z.string().min(2, 'Title is required').max(300, 'Title too long'),
  sector: z.string().min(1, 'Sector is required').max(200, 'Sector too long'),
  description: z.string().max(5000, 'Description must be under 5,000 characters').optional().nullable(),
  external_url: requiredHttpUrl,
  thumbnail: imageField,
  sort_order: z.number().int().optional().nullable(),
  is_active: z.boolean().default(true),
});

// ─────────────────────────────────────────────
// Emergency Banner & Site Settings Schemas
// ─────────────────────────────────────────────
export const bannerSchema = z.object({
  is_active: z.boolean(),
  message: z.string().trim().max(500, 'Banner message must be 500 characters or fewer'),
  url: z
    .string()
    .trim()
    .max(2000, 'Banner URL is too long')
    .optional()
    .nullable()
    .refine(
      (val) => {
        if (!val || val === '') return true;
        return isSafeBannerUrl(val);
      },
      { message: 'Banner URL must start with http://, https://, or a safe relative / path.' }
    ),
  button_text: z.string().trim().max(100).optional().nullable(),
  label: z.string().trim().max(100).optional().nullable(),
  theme_color: z.string().trim().max(40).optional().nullable(),
});

export const siteSettingsSchema = z
  .object({
    hero_stats_list: z
      .array(
        z.object({
          value: z.string().trim().min(1).max(50),
          label: z.string().trim().min(1).max(100),
        })
      )
      .max(10)
      .optional(),
    hero_stats: z
      .record(
        z.string().max(64),
        z.union([z.string().trim().max(100), z.number().finite()])
      )
      .optional(),
    general_settings: z
      .object({
        siteName: z.string().trim().max(200).optional(),
        tagline: z.string().trim().max(300).optional(),
        contactEmail: z.string().trim().email().max(255).or(z.literal('')).optional(),
        contactPhone: z.string().trim().max(50).optional(),
        address: z.string().trim().max(500).optional(),
        requireTotp: z.boolean().optional(),
        rateLimitMax: z.number().int().min(1).max(1000).optional(),
        sessionTimeoutMins: z.number().int().min(1).max(1440).optional(),
        enableMaintenanceMode: z.boolean().optional(),
        metaDescription: z.string().trim().max(1000).optional(),
      })
      .optional(),
  })
  .refine((val) => JSON.stringify(val).length <= 32 * 1024, {
    message: 'Site settings payload must not exceed 32 KB.',
  });

// ─────────────────────────────────────────────
// Public Contact Inquiry Validation Schema
// ─────────────────────────────────────────────
export const contactInquirySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  email: z.string().trim().email('Valid email address is required').max(255),
  subject: z.string().trim().max(250).optional().default('General Inquiry'),
  organization: z.string().trim().max(200).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  message: z.string().trim().min(5, 'Message must be at least 5 characters').max(5000),
});
