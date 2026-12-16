import { Pool, QueryResult, QueryResultRow } from 'pg';
import fs from 'fs';
import { ENV } from '../config/env';

// Build SSL configuration from environment — defaults rejectUnauthorized to true in production
export function buildSslConfig(): false | { rejectUnauthorized: boolean; ca?: string } {
  if (!ENV.isProduction) return false;
  const rejectUnauthorized = ENV.DB_SSL_REJECT_UNAUTHORIZED !== 'false';
  const caPath = ENV.DB_SSL_CA;
  if (caPath) {
    return { rejectUnauthorized, ca: fs.readFileSync(caPath, 'utf-8') };
  }
  return { rejectUnauthorized };
}

// PostgreSQL Connection Pool setup using validated environment variables
export const pool = new Pool({
  host: ENV.DB_HOST,
  port: ENV.DB_PORT,
  database: ENV.DB_NAME,
  user: ENV.DB_USER,
  password: ENV.isProduction ? process.env.DB_PASSWORD : process.env.DB_PASSWORD || 'postgres',
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  ssl: buildSslConfig(),
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle PostgreSQL client:', err.message);
});

/**
 * Parameterized Query Wrapper — Prevents SQL Injection Vulnerabilities.
 * Never logs raw SQL query text or parameter values on error.
 */
export async function query<T extends QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<QueryResult<T>> {
  const start = Date.now();
  try {
    const res = await pool.query<T>(text, params);
    const duration = Date.now() - start;
    if (ENV.NODE_ENV === 'development') {
      const op = text.trim().split(/\s+/)[0]?.toUpperCase() || 'SQL';
      console.log('Executed query', { operation: op, duration, rows: res.rowCount });
    }
    return res;
  } catch (error: any) {
    if (!ENV.isTest || process.env.DEBUG_DB_TESTS === 'true') {
      console.error('Database query error:', {
        code: error?.code || 'DB_ERROR',
        message: error?.message || 'Database operation failed',
      });
    }
    throw error;
  }
}

/**
 * Runs one-time startup schema migrations & alignments without dropping CHECK constraints.
 */
export async function initDbSchema(): Promise<void> {
  try {
    await query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

    // 1. Settings & Contact Inquiries tables
    await query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(255) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS site_settings (
        setting_key VARCHAR(255) PRIMARY KEY,
        setting_value JSONB NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS contact_inquiries (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(150) NOT NULL,
        email VARCHAR(255) NOT NULL,
        subject VARCHAR(250),
        organization VARCHAR(200),
        phone VARCHAR(50),
        message TEXT NOT NULL,
        ip_address VARCHAR(64),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // 2. Users schema alignments (revocation, forced temp password rotation, TOTP replay guard)
    await query('ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(50)');
    await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0');
    await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE');
    await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_totp_step BIGINT');

    // 3. Media schema alignments
    await query('ALTER TABLE media_items ADD COLUMN IF NOT EXISTS author_id UUID REFERENCES users(id) ON DELETE SET NULL');
    await query('ALTER TABLE media_items ADD COLUMN IF NOT EXISTS co_authors TEXT[] DEFAULT \'{}\'');
    await query('CREATE UNIQUE INDEX IF NOT EXISTS idx_media_unique_title_ci ON media_items (LOWER(TRIM(title)))');

    // 4. Publications schema alignments — safely ensure author_id is UUID REFERENCES users(id)
    await query(`
      DO $$
      DECLARE
        col_type TEXT;
      BEGIN
        SELECT data_type INTO col_type
          FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'publications'
           AND column_name = 'author_id';

        IF col_type IS NULL THEN
          ALTER TABLE publications ADD COLUMN author_id UUID REFERENCES users(id) ON DELETE SET NULL;
        ELSIF col_type <> 'uuid' THEN
          UPDATE publications
             SET author_id = NULL
           WHERE author_id IS NOT NULL
             AND author_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

          ALTER TABLE publications
            ALTER COLUMN author_id TYPE UUID USING NULLIF(author_id, '')::uuid;

          UPDATE publications p
             SET author_id = NULL
           WHERE p.author_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.author_id);

          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conname = 'publications_author_id_fkey'
               AND conrelid = 'publications'::regclass
          ) THEN
            ALTER TABLE publications
              ADD CONSTRAINT publications_author_id_fkey
              FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL;
          END IF;
        END IF;
      END $$;
    `);
    await query('ALTER TABLE publications ALTER COLUMN thumbnail TYPE TEXT');
    await query('ALTER TABLE publications ALTER COLUMN external_url TYPE TEXT');
    await query('ALTER TABLE publications ALTER COLUMN outlet_name TYPE TEXT');
    await query('ALTER TABLE publications ALTER COLUMN author_name TYPE TEXT');
    await query('CREATE UNIQUE INDEX IF NOT EXISTS idx_pubs_unique_title_ci ON publications (LOWER(TRIM(title)))');

    // 5. Team schema alignments & user_id backfill
    await query('ALTER TABLE team_members ADD COLUMN IF NOT EXISTS show_on_home BOOLEAN DEFAULT FALSE');
    await query('ALTER TABLE team_members ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL');
    await query('ALTER TABLE team_members ALTER COLUMN photo TYPE TEXT');
    await query('ALTER TABLE team_members ALTER COLUMN role TYPE TEXT');
    await query('ALTER TABLE team_members ALTER COLUMN team TYPE TEXT');
    await query('ALTER TABLE team_members ALTER COLUMN bio TYPE TEXT');
    await query(`
      UPDATE team_members tm
         SET user_id = u.id
        FROM users u
       WHERE tm.user_id IS NULL
         AND tm.social_links->>'email' IS NOT NULL
         AND LOWER(TRIM(u.email)) = LOWER(TRIM(tm.social_links->>'email'))
    `);

    // 6. Tools schema alignments
    await query('ALTER TABLE tools ALTER COLUMN thumbnail TYPE TEXT');
    await query('ALTER TABLE tools ALTER COLUMN external_url TYPE TEXT');
    await query('ALTER TABLE tools ALTER COLUMN sector TYPE TEXT');

    console.log('✅ Database schema verified and initialized.');
  } catch (error: any) {
    console.warn('⚠️ Non-fatal DB schema initialization warning:', error?.message || error);
  }
}
