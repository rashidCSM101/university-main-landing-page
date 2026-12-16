import 'dotenv/config';
import { ENV } from './config/env';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { apiRateLimiter } from './middleware/rateLimiter';
import authRoutes from './routes/auth';
import publicRoutes from './routes/public';
import adminMediaRoutes from './routes/adminMedia';
import adminPubsRoutes from './routes/adminPubs';
import adminProjectsRoutes from './routes/adminProjects';
import adminTeamRoutes from './routes/adminTeam';
import adminToolsRoutes from './routes/adminTools';
import adminUsersRoutes from './routes/adminUsers';
import adminAuditRoutes from './routes/adminAudit';
import adminSystemRoutes from './routes/adminSystem';
import { initDbSchema } from './db/index';

const app = express();
const PORT = ENV.PORT;
const isProduction = ENV.isProduction;

// Trust first reverse proxy hop so req.ip & rate limiters reflect real client IP
app.set('trust proxy', 1);

// Security HTTP Headers via Helmet (public routes allow cross-origin resource loading)
app.use(
  helmet({
    contentSecurityPolicy: isProduction,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// Restrict sensitive auth & admin endpoints to same-origin resource policy
app.use(
  ['/api/v1/auth', '/api/v1/admin'],
  helmet.crossOriginResourcePolicy({ policy: 'same-origin' })
);

// Request Logging (Morgan)
if (!ENV.isTest) {
  const morganFormat = process.env.MORGAN_FORMAT || (isProduction ? 'combined' : 'dev');
  app.use(morgan(morganFormat));
}

// CORS Configuration — gate localhost dev origins strictly on !isProduction
const allowedOrigins = [
  ...(!isProduction ? ['http://localhost:5173', 'http://localhost:5174'] : []),
  'https://hex-byte.tech',
  ENV.CLIENT_URL,
  ENV.ADMIN_URL,
].filter(Boolean) as string[];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Reject disallowed origins cleanly without throwing HTTP 500
      return callback(null, false);
    },
    credentials: true,
  })
);

// Cookie Parser
app.use(cookieParser(ENV.COOKIE_SECRET));

// Tight 64 KB body limit on authentication endpoints before global 10 MB parser
app.use(
  '/api/v1/auth',
  express.json({ limit: '64kb' }),
  express.urlencoded({ extended: true, limit: '64kb' })
);

// Global Body Parsers (10 MB cap for Base64 raster images; Zod caps each image at 4 MB)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Global Rate Limiting
app.use('/api/', apiRateLimiter);

// System Health Check (omits internal environment disclosure)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'OK',
    service: 'WenClims Weather & Climate API Server',
    timestamp: new Date().toISOString(),
  });
});

// API Routes (v1)
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/public', publicRoutes);
app.use('/api/v1', publicRoutes); // Direct shorthand fallback (includes public GET /system/banner)

// Protected Admin API Routes (v1)
app.use('/api/v1/admin/media', adminMediaRoutes);
app.use('/api/v1/admin/publications', adminPubsRoutes);
app.use('/api/v1/admin/projects', adminProjectsRoutes);
app.use('/api/v1/admin/team', adminTeamRoutes);
app.use('/api/v1/admin/tools', adminToolsRoutes);
app.use('/api/v1/admin/users', adminUsersRoutes);
app.use('/api/v1/admin/audit-logs', adminAuditRoutes);
app.use('/api/v1/admin/system', adminSystemRoutes);

// Global Error Handler — prevents sensitive stack trace leaks in client response
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({ error: 'Request payload too large.' });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Malformed JSON payload.' });
  }

  console.error('Unhandled Server Error:', err instanceof Error ? err.message : err);
  return res.status(500).json({
    error: 'An internal server error occurred.',
    message: ENV.NODE_ENV === 'development' ? err?.message : undefined,
  });
});

export default app;

async function startServer() {
  await initDbSchema();
  app.listen(PORT, () => {
    console.log(`🚀 WenClims Express Server running on http://localhost:${PORT}`);
  });
}

if (process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
