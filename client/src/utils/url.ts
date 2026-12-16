const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

const ALLOWED_EMBED_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'maps.google.com',
  'www.google.com',
]);

/**
 * Validates and normalizes an HTTP(S) URL or a safe single-slash relative path (/...).
 * Rejects javascript:, data:, vbscript:, protocol-relative //, traversal .., and malformed URLs.
 */
export function sanitizeHttpUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null;

  // Reject protocol-relative URLs explicitly
  if (trimmed.startsWith('//')) return null;

  // Allow safe single-slash internal/local paths
  if (trimmed.startsWith('/')) {
    if (trimmed.includes('\\') || /(?:^|\/)\.\.(?:\/|$|[?#])/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.hostname)) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates an iframe embed source against an explicit HTTPS host allowlist
 * or safe local /assets/ and /uploads/ PDF paths.
 */
export function sanitizeEmbedUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null;

  if (trimmed.startsWith('//')) return null;

  // Allow safe local PDF paths under /assets/ or /uploads/
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/uploads/')) {
    if (trimmed.includes('\\') || /(?:^|\/)\.\.(?:\/|$|[?#])/.test(trimmed)) {
      return null;
    }
    const cleanPath = trimmed.split(/[?#]/)[0].toLowerCase();
    if (
      cleanPath.endsWith('.pdf') ||
      cleanPath.startsWith('/assets/docs/') ||
      cleanPath.startsWith('/uploads/pdf/')
    ) {
      return trimmed;
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_EMBED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Ensures any external web link (e.g. www.linkedin.com/in/...) resolves to a safe
 * http(s) URL or safe single-slash path, falling back to '#' for unsafe schemes.
 */
export function formatExternalUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '#';
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || trimmed.startsWith('//')) {
    return '#';
  }

  if (trimmed.startsWith('/')) {
    return sanitizeHttpUrl(trimmed) || '#';
  }

  // If an explicit URI scheme is present, only allow valid http(s)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return sanitizeHttpUrl(trimmed) || '#';
  }

  // Bare domain/path (e.g. linkedin.com/in/...) -> prepend https:// and validate
  return sanitizeHttpUrl(`https://${trimmed}`) || '#';
}
