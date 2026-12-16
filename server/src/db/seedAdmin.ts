import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool, query } from './index';

/**
 * Seeds the initial Super Admin account from environment variables
 * (`SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, and optional `SUPER_ADMIN_NAME`).
 * Never overwrites existing credentials (`ON CONFLICT (email) DO NOTHING`).
 */
export async function seedSuperAdmin(): Promise<void> {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME?.trim() || 'Super Administrator';

  if (!email || !email.includes('@')) {
    throw new Error('SUPER_ADMIN_EMAIL environment variable is required and must be a valid email address.');
  }

  if (!password || password.length < 12 || password.length > 72) {
    throw new Error('SUPER_ADMIN_PASSWORD environment variable is required and must be between 12 and 72 characters.');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await query(
    `INSERT INTO users (name, email, password_hash, role, is_active, must_change_password, token_version)
     VALUES ($1, $2, $3, 'super_admin', TRUE, FALSE, 0)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email`,
    [name, email, passwordHash]
  );

  if (result.rows.length > 0) {
    console.log(`✅ Seeded super_admin account for ${result.rows[0].email}`);
  } else {
    console.log(`ℹ️  Super admin account for ${email} already exists; skipped without modifying password.`);
  }
}

if (require.main === module) {
  seedSuperAdmin()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('❌ Failed to seed super_admin:', err instanceof Error ? err.message : err);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}
