/**
 * Strictly validates and sanitizes URLs used in Admin UI inputs and <a href> sinks.
 * Allows ONLY:
 *  - http://...
 *  - https://...
 *  - mailto:... (when allowMailto is true, default true)
 *  - single-slash internal relative paths /... (not starting with //, when allowRelative is true, default true)
 * Rejects javascript:, data:, vbscript:, protocol-relative //, control characters, and malformed URLs.
 */
export interface SanitizeUrlOptions {
  allowRelative?: boolean;
  allowMailto?: boolean;
}

export function sanitizeAdminUrl(
  rawUrl?: string | null,
  options: SanitizeUrlOptions = {}
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const { allowRelative = true, allowMailto = true } = options;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject ASCII control characters and whitespace inside URL schemes/attributes
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }

  // Allow safe single-slash internal paths (must not start with // or contain .. path traversal)
  if (trimmed.startsWith('/')) {
    if (!allowRelative || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return null;
    }
    if (/(?:^|\/)\.\.(?:\/|$)/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();

    if (protocol === 'http:' || protocol === 'https:') {
      if (!parsed.hostname) return null;
      return parsed.toString();
    }

    if (protocol === 'mailto:' && allowMailto) {
      return trimmed;
    }

    return null;
  } catch {
    return null;
  }
}
