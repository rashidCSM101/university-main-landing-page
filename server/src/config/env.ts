import 'dotenv/config';

const INSECURE_SECRET_PLACEHOLDERS = new Set([
  '',
  'changeme',
  'secret',
  'password',
  'postgres',
  'your_postgres_password_here',
  'your_strong_random_jwt_access_secret_here',
  'your_strong_random_jwt_refresh_secret_here',
  'your_strong_random_cookie_secret_here',
  'dev_only_insecure_fallback_jwt_secret_do_not_use',
  'dev_only_insecure_fallback_refresh_secret_do_not_use',
  'dev_only_insecure_fallback_cookie_secret_do_not_use',
  'test_only_jwt_secret_not_for_production',
]);

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const normalized = value.trim().toLowerCase();
  return INSECURE_SECRET_PLACEHOLDERS.has(normalized);
}

export function validateProductionEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') {
    return;
  }

  const requiredSecrets: Array<{ key: string; minLength: number }> = [
    { key: 'JWT_SECRET', minLength: 32 },
    { key: 'JWT_REFRESH_SECRET', minLength: 32 },
    { key: 'COOKIE_SECRET', minLength: 32 },
    { key: 'DB_PASSWORD', minLength: 8 },
  ];

  const errors: string[] = [];

  for (const { key, minLength } of requiredSecrets) {
    const raw = env[key];
    if (!raw || raw.trim() === '') {
      errors.push(`${key} is missing`);
    } else if (isPlaceholder(raw)) {
      errors.push(`${key} uses an insecure default/placeholder value`);
    } else if (raw.trim().length < minLength) {
      errors.push(`${key} must be at least ${minLength} characters long in production`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `FATAL: Refusing to start in production due to insecure environment configuration: ${errors.join('; ')}.`
    );
  }
}

// Fail fast immediately when loaded in production
validateProductionEnv(process.env);

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

if (!isProduction && !isTest) {
  if (isPlaceholder(process.env.JWT_SECRET)) {
    console.warn('⚠️  WARNING: JWT_SECRET is missing or uses a placeholder. Using a dev-only fallback secret.');
  }
  if (isPlaceholder(process.env.JWT_REFRESH_SECRET)) {
    console.warn('⚠️  WARNING: JWT_REFRESH_SECRET is missing or uses a placeholder. Using a dev-only fallback secret.');
  }
}

export const ENV = {
  NODE_ENV: nodeEnv,
  isProduction,
  isTest,
  PORT: parseInt(process.env.PORT || '5000', 10),
  JWT_SECRET:
    process.env.JWT_SECRET && process.env.JWT_SECRET.trim() !== ''
      ? process.env.JWT_SECRET
      : 'dev_only_insecure_fallback_jwt_secret_do_not_use',
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET && process.env.JWT_REFRESH_SECRET.trim() !== ''
      ? process.env.JWT_REFRESH_SECRET
      : 'dev_only_insecure_fallback_refresh_secret_do_not_use',
  COOKIE_SECRET:
    process.env.COOKIE_SECRET && process.env.COOKIE_SECRET.trim() !== ''
      ? process.env.COOKIE_SECRET
      : 'dev_only_insecure_fallback_cookie_secret_do_not_use',
  DB_HOST: process.env.DB_HOST || 'localhost',
  DB_PORT: parseInt(process.env.DB_PORT || '5432', 10),
  DB_NAME: process.env.DB_NAME || 'wenclims_db',
  DB_USER: process.env.DB_USER || 'postgres',
  DB_PASSWORD: isProduction ? (process.env.DB_PASSWORD as string) : process.env.DB_PASSWORD || 'postgres',
  DB_SSL_CA: process.env.DB_SSL_CA,
  DB_SSL_REJECT_UNAUTHORIZED: process.env.DB_SSL_REJECT_UNAUTHORIZED,
  CLIENT_URL: process.env.CLIENT_URL,
  ADMIN_URL: process.env.ADMIN_URL,
};
