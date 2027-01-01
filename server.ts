import express from 'express';
import path from 'path';
import { initScraperScheduler } from './server/services/scraperScheduler';
import { initSubscriptionReminderScheduler } from './server/services/subscriptionReminderScheduler';
import { initBroadcastScheduleWorker } from './server/services/broadcastScheduleWorker';
import { initSmartNotificationScheduler } from './server/services/smartNotificationScheduler';
import { initUnifiedNotificationScheduler } from './server/services/unifiedNotificationScheduler';
import { featureFlags, updateFeatureFlags, setFeatureFlags } from './server/config/featureFlags';
import { FeatureFlagsRepository } from './server/db/repositories/FeatureFlagsRepository';
import { isMongoConfigured } from './server/db/mongodb';
import { createServer as createViteServer } from 'vite';

import { AuditRepository } from './server/db/repositories/AuditRepository';
import { runWithAuditRequestContext } from './server/utils/auditRequestContext';
import { authMiddleware, requireAdminPermission } from './server/auth/authManager';
import { authRouter } from './server/routes/authRoutes';
import { jobRouter } from './server/routes/jobRoutes';
import { applicationRouter } from './server/routes/applicationRoutes';
import { pricingRouter } from './server/routes/pricingRoutes';
import { applySettingsRouter } from './server/routes/applySettingsRoutes';
import { scraperRouter } from './server/routes/scraperRoutes';
import { seoRouter } from './server/routes/seoRoutes';
import { extendedSeoRouter } from './server/routes/extendedSeoRoutes';
import { startGoogleIndexingWorker } from './server/services/googleIndexingService';
import { transactionRouter } from './server/routes/transactionRoutes';
import { userRouter } from './server/routes/userRoutes';
import { adRouter } from './server/routes/adRoutes';
import { auditRouter } from './server/routes/auditRoutes';
import { paymentSettingsRouter } from './server/routes/paymentSettingsRoutes';
import { locationRouter } from './server/routes/locationRoutes';
import { jobVisibilityRouter } from './server/routes/jobVisibilityRoutes';
import { notificationRouter } from './server/routes/notificationRoutes';
import { currencyRouter } from './server/routes/currencyRoutes';
import { kycRouter } from './server/routes/kycRoutes';
import { systemSettingsRouter } from './server/routes/systemSettingsRoutes';
import { communicationProviderRouter } from './server/routes/communicationProviderRoutes';
import { whatsappQrGatewayRouter } from './server/routes/whatsappQrGatewayRoutes';
import { androidSimGatewayRouter } from './server/routes/androidSimGatewayRoutes';
import { broadcastRouter } from './server/routes/broadcastRoutes';
import { centralHistoryRouter } from './server/routes/centralHistoryRoutes';
import { feeLogRouter } from './server/routes/feeLogRoutes';
import { subscriberRouter } from './server/routes/subscriberRoutes';
import { chatRouter } from './server/routes/chatMessageRoutes';
import { AdminFeatureFlags } from './src/types/job';

async function startServer() {
  const app = express();
  // Trust only local/private reverse proxies (Render internal router, Cloud Run / local Nginx proxy).
  // Express evaluates X-Forwarded-For right-to-left and stops at the first non-private client IP,
  // preventing external clients from spoofing X-Forwarded-For headers.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');

  // Port configuration:
  // - In AI Studio preview environment, an internal Nginx proxy listens on NGINX_PORT (8080) and forwards to DEFAULT_APP_PORT (3000).
  // - In cloud deployments (Render, Heroku, Cloud Run, AWS, Railway, etc.), NGINX_PORT is not set and the platform provides PORT.
  // - If environment provides a valid PORT without a local reverse proxy collision, honor it.
  const isAistudioProxy = Boolean(process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT);
  const PORT = (!isAistudioProxy && process.env.PORT)
    ? parseInt(process.env.PORT, 10)
    : parseInt(process.env.DEFAULT_APP_PORT || '3000', 10);

  const normalizeOrigin = (value?: string) => (value || '').trim().replace(/\/+$/, '');
  const trustedOrigins = new Set<string>(
    [
      'https://jobmarkaz.pk',
      'https://www.jobmarkaz.pk',
      'https://hybrid-job-portal.vercel.app',
      'http://localhost:3000',
      'http://localhost:5173',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:5173',
      process.env.FRONTEND_URL || '',
      ...(process.env.CORS_ALLOWED_ORIGINS || '').split(',')
    ]
      .map(normalizeOrigin)
      .filter(Boolean)
  );

  // Basic security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Trusted-origin CORS allowlist (blocks arbitrary external origin reflection)
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const normalizedOrigin = normalizeOrigin(rawOrigin);

    if (normalizedOrigin && trustedOrigins.has(normalizedOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Global authentication & dev passkey inspection middleware
  app.use(authMiddleware);

  // Automatically capture successful admin API mutations that do not already
  // write a specific audit event. Request bodies and query strings are excluded.
  app.use((req: any, res: any, next: any) => {
    const auditContext = { auditRecorded: false };
    runWithAuditRequestContext(auditContext, () => {
      res.once('finish', () => {
        const method = String(req.method || '').toUpperCase();
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return;
        if (res.statusCode < 200 || res.statusCode >= 300) return;

        const requestPath = String(req.originalUrl || req.url || '').split('?')[0];
        if (!requestPath.startsWith('/api/') || requestPath.startsWith('/api/audit-logs')) return;
        if (auditContext.auditRecorded) return;

        const actorRole = String(req.user?.role || '');
        const adminRoles = [
          'Super Admin',
          'Admin',
          'Job Moderator',
          'Scraper Manager',
          'Payment Manager',
          'Finance Manager',
          'SEO Manager',
          'Advertisement Manager'
        ];
        if (!adminRoles.includes(actorRole)) return;

        const ip = typeof req.ip === 'string' && req.ip.trim() ? req.ip : undefined;
        const pathLower = requestPath.toLowerCase();
        const category = /payment|transaction|wallet|subscription|pricing|refund/.test(pathLower)
          ? 'payments'
          : /job|application|scraper|cv/.test(pathLower)
            ? 'jobs'
            : /user|auth|role|permission/.test(pathLower)
              ? 'users'
              : pathLower.split('/').some((segment: string) => ['ad', 'ads', 'campaign', 'campaigns'].includes(segment)) || pathLower.includes('banner')
                ? 'ads'
                : /kyc|badge|verification/.test(pathLower)
                  ? 'kyc'
                  : 'security';

        void AuditRepository.add({
          user: req.user?.name || req.user?.email || 'Administrator',
          role: actorRole,
          action: `Admin API: ${method} ${requestPath}`,
          target: 'Admin API Operation',
          status: 'Success',
          ...(ip ? { ip, ipAddress: ip } : {}),
          details: {
            description: `Successful administrative API operation: ${method} ${requestPath}`,
            category,
            severity: 'success',
            source: 'Automatic Admin Activity Capture',
            httpMethod: method,
            httpStatus: res.statusCode
          }
        }).catch((err: any) => {
          console.error('[AdminActivityAudit] Failed to persist automatic activity event:', err?.message || err);
        });
      });
      next();
    });
  });

  // API Route: Healthcheck
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'Job Markaz API', uptime: process.uptime() });
  });

  // API Route: Feature Flags (Backward Compatible)
  app.get('/api/admin/feature-flags', async (req, res) => {
    try {
      if (isMongoConfigured()) {
        const flags = await FeatureFlagsRepository.getFlags();
        setFeatureFlags(flags);
      }
    } catch (err) {
      console.warn('[API] Could not fetch feature flags from MongoDB, serving cached flags:', err);
    }
    res.json(featureFlags);
  });

  app.post('/api/admin/feature-flags', requireAdminPermission('settings.manage'), async (req, res) => {
    try {
      let updated: AdminFeatureFlags;
      if (isMongoConfigured()) {
        updated = await FeatureFlagsRepository.saveFlags(req.body, featureFlags);
        setFeatureFlags(updated);
      } else {
        updated = updateFeatureFlags(req.body);
      }

      const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
        user: (req as any).user?.name || (req as any).user?.email || 'Administrator',
        role: (req as any).user?.role || 'Admin',
        action: 'Feature Flags Updated',
        target: 'System Configuration',
        status: 'Success'
      }, 'POST /api/admin/feature-flags');

      res.json({
        success: true,
        featureFlags,
        ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
      });
    } catch (err: any) {
      console.error('[API Error] Failed to update feature flags:', err);
      res.status(500).json({ success: false, message: err?.message || 'Failed to persist feature flags.' });
    }
  });

  // Dynamic Sitemap & Robots.txt at Root & /api/
  app.get('/sitemap.xml', (req, res) => {
    res.redirect('/api/seo/sitemap.xml');
  });
  app.get('/robots.txt', (req, res) => {
    res.redirect('/api/seo/robots.txt');
  });

  // Mount Modular Production REST API Routers
  app.use('/api/auth', authRouter);
  app.use('/api/jobs', jobRouter);
  app.use('/api/applications', applicationRouter);
  app.use('/api/pricing', pricingRouter);
  app.use('/api/apply-settings', applySettingsRouter);
  app.use('/api/scraper', scraperRouter);
  app.use('/api/seo', seoRouter);
  app.use('/api/seo', extendedSeoRouter);
  app.use('/api/transactions', transactionRouter);
  app.use('/api/users', userRouter);
  // Campaign responses vary by authenticated account (owner history vs public live ads).
  // Explicitly prevent browser/CDN caches from replaying another session's campaign list.
  app.use('/api/ads', (req, res, next) => {
    if (!req.path.endsWith('/creative')) {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, max-age=0, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Vary', 'Authorization, Origin');
    }
    next();
  });
  app.use('/api/ads', adRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/payment-settings', paymentSettingsRouter);
  app.use('/api/locations', locationRouter);
  app.use('/api/jobs-visibility', jobVisibilityRouter);
  app.use('/api/notifications', notificationRouter);
  app.use('/api/currency', currencyRouter);
  app.use('/api/kyc', kycRouter);
  app.use('/api/settings/communication/providers', communicationProviderRouter);
  app.use('/api/settings/communication/providers/whatsapp-qr', whatsappQrGatewayRouter);
  app.use('/api/android-sim-gateway', androidSimGatewayRouter);
  app.use('/api/settings', systemSettingsRouter);
  app.use('/api/broadcasts', broadcastRouter);
  app.use('/api/central-history', centralHistoryRouter);
  app.use('/api/fee-logs', feeLogRouter);
  app.use('/api/subscribers', subscriberRouter);
  app.use('/api/chat', chatRouter);

  // Serve public SEO pages directly on the Render host as well as through Vercel rewrites.
  // Without these aliases, Render's SPA fallback returns index.html for guest SEO URLs.
  app.use((req, res, next) => {
    const pathname = req.path;
    let targetPath: string | null = null;
    let targetRouter: typeof seoRouter | typeof extendedSeoRouter | null = null;

    if (pathname === '/job-discovery') {
      // Keep this directory page server-rendered so its page-specific SEO metadata and
      // directory content are present in the initial HTML response.
      targetPath = '/public-discovery';
      targetRouter = seoRouter;
    } else if (pathname === '/career-guidance') {
      // Keep the guide index server-rendered for reliable indexing while the shared
      // public shell preserves the guest header, admin placements and ticker.
      targetPath = '/public-career-guidance';
      targetRouter = extendedSeoRouter;
    } else if (/^[/]career-guidance[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]career-guidance/, '/public-career-guidance');
      targetRouter = extendedSeoRouter;
    } else if (/^[/]employers[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]employers/, '/public-employer');
      targetRouter = extendedSeoRouter;
    } else if (/^[/]jobs[/]category[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]category/, '/public-category');
      targetRouter = seoRouter;
    } else if (/^[/]jobs[/]city[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]city/, '/public-city');
      targetRouter = seoRouter;
    } else if (/^[/]jobs[/]province[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]province/, '/public-province');
      targetRouter = seoRouter;
    } else if (/^[/]jobs[/]district[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]district/, '/public-district');
      targetRouter = seoRouter;
    } else if (/^[/]jobs[/]country[/][^/]+$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]country/, '/public-country');
      targetRouter = seoRouter;
    } else if (/^[/]jobs[/][^/]+$/.test(pathname) && !/^[/]jobs[/](category|city)$/.test(pathname)) {
      targetPath = pathname.replace(/^[/]jobs[/]/, '/public-job/');
      targetRouter = seoRouter;
    }

    if (!targetPath || !targetRouter) return next();
    const originalUrl = req.url;
    const queryIndex = originalUrl.indexOf('?');
    const query = queryIndex >= 0 ? originalUrl.slice(queryIndex) : '';
    req.url = targetPath + query;
    targetRouter(req, res, (error?: any) => {
      req.url = originalUrl;
      if (error) return next(error);
      if (!res.headersSent) return next();
    });
  });

  // Catch-all 404 handler for unhandled /api/* routes so they NEVER return HTML / index.html
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      message: `API endpoint not found: ${req.method} ${req.originalUrl}`
    });
  });

  // Global Error Handler for API
  app.use((err: any, req: any, res: any, next: any) => {
    console.error('[API Server Error]', err);
    if (res.headersSent) return next(err);
    res.status(500).json({ success: false, message: 'Internal server error occurred.' });
  });

  // Vite Middleware in Development (initialized concurrently so PORT binds immediately for health checks)
  if (process.env.NODE_ENV !== 'production') {
    const viteReadyPromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    }).catch((err: any) => {
      console.error('[Vite Dev Server Init Error]', err);
      throw err;
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await viteReadyPromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Job Markaz production server running on http://0.0.0.0:${PORT}`);
    // Defer background schedulers until the HTTP port is bound and ready
    initScraperScheduler();
    initSubscriptionReminderScheduler();
    initBroadcastScheduleWorker();
    initSmartNotificationScheduler();
    initUnifiedNotificationScheduler();
    startGoogleIndexingWorker();
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Server Error] Port ${PORT} is already in use (EADDRINUSE). A process is already listening on this port.`);
    } else {
      console.error('[Server Error]', err);
    }
  });
}

startServer().catch((err) => {
  console.error('[Server Fatal Startup Error]', err);
  process.exit(1);
});