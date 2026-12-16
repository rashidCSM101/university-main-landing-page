import request from 'supertest';
import jwt from 'jsonwebtoken';
import { ENV, validateProductionEnv } from '../src/config/env';
import * as db from '../src/db/index';
import {
  imageField,
  toolSchema,
  teamMemberSchema,
  bannerSchema,
  siteSettingsSchema,
  contactInquirySchema,
  changePasswordSchema,
} from '../src/utils/validation';
import { generateTempPassword } from '../src/utils/password';
import app from '../src/index';

const JWT_SECRET = ENV.JWT_SECRET;

describe('Security & Access Control Tests', () => {
  describe('1. Unauthenticated Access Protection', () => {
    it('should return 401 Unauthorized when requesting protected admin media without a token', async () => {
      const res = await request(app).get('/api/v1/admin/media');
      expect(res.status).toBe(401);
      expect(res.body.error).toContain('Authentication required');
    });

    it('should return 401 Unauthorized when requesting super admin audit logs without a token', async () => {
      const res = await request(app).get('/api/v1/admin/audit-logs');
      expect(res.status).toBe(401);
    });
  });

  describe('2. Role-Based Access Control (RBAC)', () => {
    it('should return 403 Forbidden when an Editor attempts to access Admin user management', async () => {
      const editorToken = jwt.sign(
        { id: 'usr_editor_123', name: 'Editor User', email: 'editor@wenclims.org', role: 'editor' },
        JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${editorToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('admin permissions or higher required');
    });

    it('should accept valid accessToken from HttpOnly cookie and enforce RBAC', async () => {
      const editorToken = jwt.sign(
        { id: 'usr_editor_cookie', name: 'Editor Cookie', email: 'editor@wenclims.org', role: 'editor' },
        JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Cookie', [`accessToken=${editorToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('admin permissions or higher required');
    });
  });

  describe('3. Token Tampering, Algorithm Pinning & Revocation Protection', () => {
    it('should reject tampered or invalid JWT access tokens', async () => {
      const invalidToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalidpayload.signature';

      const res = await request(app)
        .get('/api/v1/admin/media')
        .set('Authorization', `Bearer ${invalidToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('Invalid or expired authentication token');
    });

    it('should reject unsigned alg:none JWT tokens', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({ id: 'usr_admin', name: 'Fake', email: 'fake@wenclims.org', role: 'super_admin' })
      ).toString('base64url');
      const noneToken = `${header}.${payload}.`;

      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${noneToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('Invalid or expired authentication token');
    });

    it('should reject revoked sessions when token_version does not match database', async () => {
      const userId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const staleToken = jwt.sign(
        { id: userId, name: 'Admin', email: 'admin@wenclims.org', role: 'super_admin', token_version: 1 },
        JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      const querySpy = jest.spyOn(db, 'query').mockResolvedValueOnce({
        rows: [
          {
            id: userId,
            name: 'Admin',
            email: 'admin@wenclims.org',
            role: 'super_admin',
            is_active: true,
            token_version: 2,
            must_change_password: false,
          },
        ],
        rowCount: 1,
        command: 'SELECT',
        oid: 0,
        fields: [],
      });

      process.env.ENFORCE_DB_AUTH_IN_TESTS = 'true';
      try {
        const res = await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${staleToken}`);

        expect(res.status).toBe(401);
        expect(res.body.error).toContain('revoked');
      } finally {
        delete process.env.ENFORCE_DB_AUTH_IN_TESTS;
        querySpy.mockRestore();
      }
    });
  });

  describe('4. Input Validation & Injection Protection', () => {
    it('should return 400 Validation Error for malformed email on login', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.11')
        .send({ email: 'not-an-email', password: 'password123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation failed');
    });

    it('should safely handle SQL injection payload without blowing up the query', async () => {
      const sqlPayload = "' OR '1'='1' --";

      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.12')
        .send({ email: sqlPayload, password: 'password' });

      expect(res.status).toBe(400);
    });

    it('should reject oversized payloads (>64KB) on /api/v1/auth endpoints', async () => {
      const hugePadding = 'a'.repeat(70 * 1024);
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.13')
        .send({ email: 'test@wenclims.org', password: 'password123', extra: hugePadding });

      expect(res.status).toBe(413);
    });

    it('should block XSS schemes and SVG data URIs in imageField, toolSchema, teamMemberSchema, and bannerSchema', () => {
      expect(imageField.safeParse('javascript:alert(1)').success).toBe(false);
      expect(imageField.safeParse('data:text/html;base64,PHNjcmlwdD4=').success).toBe(false);
      expect(imageField.safeParse('data:image/svg+xml;base64,PHN2Zz4=').success).toBe(false);
      expect(imageField.safeParse('/assets/../etc/passwd').success).toBe(false);
      expect(imageField.safeParse('//evil.example/img.png').success).toBe(false);

      expect(imageField.safeParse('https://hex-byte.tech/photo.webp').success).toBe(true);
      expect(imageField.safeParse('/assets/images/hero.webp').success).toBe(true);
      expect(imageField.safeParse('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA').success).toBe(true);

      expect(
        toolSchema.safeParse({ title: 'Climate Atlas', sector: 'Climate', external_url: '' }).success
      ).toBe(false);
      expect(
        toolSchema.safeParse({ title: 'Climate Atlas', sector: 'Climate', external_url: 'javascript:alert(1)' }).success
      ).toBe(false);
      expect(
        toolSchema.safeParse({ title: 'Climate Atlas', sector: 'Climate', external_url: 'https://pakclimtool.com' }).success
      ).toBe(true);

      expect(
        teamMemberSchema.safeParse({
          name: 'Researcher',
          slug: 'researcher',
          social_links: { linkedin: 'javascript:alert(1)' },
        }).success
      ).toBe(false);

      expect(
        bannerSchema.safeParse({
          is_active: true,
          message: 'Alert',
          url: '//evil.com/phish',
        }).success
      ).toBe(false);

      expect(
        bannerSchema.safeParse({
          is_active: true,
          message: 'Alert',
          url: '/publications',
          button_text: 'Read Report',
          theme_color: 'red',
        }).success
      ).toBe(true);

      expect(siteSettingsSchema.safeParse({ hero_stats_list: [{ value: '23', label: 'Publications' }] }).success).toBe(true);
      expect(
        contactInquirySchema.safeParse({
          name: 'Dr. Jane',
          email: 'jane@example.org',
          message: 'Interested in attribution collaboration.',
        }).success
      ).toBe(true);
      expect(changePasswordSchema.safeParse({ current_password: 'old', new_password: 'newpassword123' }).success).toBe(true);
    });
  });

  describe('5. Role Hierarchy Enforcement', () => {
    it('should return 403 Forbidden when a Member attempts to access Admin Projects', async () => {
      const memberToken = jwt.sign(
        { id: 'usr_member_123', name: 'Member User', email: 'member@wenclims.org', role: 'member' },
        JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      const res = await request(app)
        .post('/api/v1/admin/projects')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          title: 'Test Project',
          slug: 'test-project',
        });

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('permissions or higher required');
    });
  });

  describe('6. Public Endpoints, Hardened Headers, CORS & Env Guards', () => {
    it('should return 200 OK for public health check without leaking NODE_ENV', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('OK');
      expect(res.body).not.toHaveProperty('environment');
    });

    it('should return public emergency banner payload', async () => {
      const res = await request(app).get('/api/v1/system/banner');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('is_active');
    });

    it('should enforce same-origin CORP on /api/v1/auth and /api/v1/admin and not crash on disallowed CORS origin', async () => {
      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Origin', 'https://malicious.example.com');

      expect(res.status).toBe(401);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    });

    it('should allow logout without an active access token and clear cookies', async () => {
      const res = await request(app).post('/api/v1/auth/logout');
      expect(res.status).toBe(200);
      const setCookies: string[] = Array.isArray(res.headers['set-cookie'])
        ? res.headers['set-cookie']
        : res.headers['set-cookie']
          ? [res.headers['set-cookie'] as unknown as string]
          : [];
      expect(setCookies.some((c) => c.startsWith('accessToken=;'))).toBe(true);
      expect(setCookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);
    });

    it('should fail fast in production when secrets are missing or placeholders and generate high-entropy temp passwords', () => {
      expect(() =>
        validateProductionEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'your_strong_random_jwt_access_secret_here',
          JWT_REFRESH_SECRET: '',
          COOKIE_SECRET: 'short',
          DB_PASSWORD: 'postgres',
        })
      ).toThrow(/FATAL/);

      const tempPwd = generateTempPassword();
      expect(tempPwd.length).toBeGreaterThanOrEqual(16);
    });
  });
});
