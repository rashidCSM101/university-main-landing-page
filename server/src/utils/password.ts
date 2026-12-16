import crypto from 'crypto';

/**
 * Generates a cryptographically strong random temporary password
 * with 96 bits of entropy (12 random bytes encoded as 16 base64url chars).
 */
export function generateTempPassword(): string {
  return crypto.randomBytes(12).toString('base64url');
}
