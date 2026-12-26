import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { generalStore } from './lib/rate-limit.js';
import { env } from './env.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requestId } from './middleware/request-id.js';
import { healthRouter } from './modules/health/health.routes.js';
import { publicRouter } from './modules/public/public.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { adminVerificationRouter, verificationRouter } from './modules/verification/verification.routes.js';
import { providerRouter } from './modules/provider/provider.routes.js';
import { providerComplaintsRouter } from './modules/provider/complaints.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { accountRouter } from './modules/account/account.routes.js';
import { providerDashboardRouter } from './modules/dashboard/provider.dashboard.routes.js';
import { adminOverviewRouter } from './modules/dashboard/admin.overview.routes.js';
import { adminPhoneRouter } from './modules/dashboard/admin.phone.routes.js';
import { adminOffersRouter } from './modules/dashboard/admin.offers.routes.js';
import { adminReportsRouter } from './modules/dashboard/admin.reports.routes.js';
import { meReportsRouter } from './modules/dashboard/me.reports.routes.js';
import { meLedgerRouter } from './modules/dashboard/me.ledger.routes.js';
import { passCheckRouter, serviceRouter } from './modules/service/service.routes.js';
import { providerOffersRouter } from './modules/dashboard/provider.offers.routes.js';
import { cafeAdminRouter, cafeProviderRouter, cafeStudentRouter } from './modules/dashboard/cafe.routes.js';
import { previewRouter } from './modules/dashboard/preview.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { favoritesRouter } from './modules/booking/favorites.routes.js';
import { housingChatRouter } from './modules/booking/housing-chat.routes.js';
import { offerChatRouter } from './modules/booking/offer-chat.routes.js';
import { tripChatRouter } from './modules/booking/trip-chat.routes.js';
import { adminReviewsRouter, providerReviewsRouter, publicReviewsRouter, reviewsRouter } from './modules/booking/reviews.routes.js';
import { inboxRouter, ownerInboxRouter } from './modules/dashboard/inbox.routes.js';
import { providerImagesRouter } from './modules/provider/images.routes.js';
import { adminPagesRouter, publicPagesRouter } from './modules/content/pages.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';
import { adminComplaintRouter, complaintRouter } from './modules/complaints/complaint.routes.js';
import { studentOptionsRouter } from './modules/booking/student-options.routes.js';
import { adminUsersRouter } from './modules/dashboard/admin.users.routes.js';
import { adminCatalogRouter } from './modules/dashboard/admin.catalog.routes.js';
import { adminChartsRouter, restaurantChartsRouter } from './modules/dashboard/charts.routes.js';
import { attachAuth, refusePreviewWrites, refuseWhenImpersonating } from './middleware/auth.js';
import { sameOriginOnly } from './middleware/same-origin.js';
import { csrfProtection } from './middleware/csrf.js';

export function createApp(): Express {
  const app = express();

  // Keep forwarded headers untrusted until the deployment proxy is verified.
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.corsOrigins.length > 0 ? env.corsOrigins : false,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  /* One proxy sits in front of the API (the platform's edge), and it appends
     the real client address. Trusting exactly one hop reads that address and
     ignores anything the caller wrote into X-Forwarded-For itself, so every
     user is not counted in a single shared bucket. */
  app.set('trust proxy', 1);

  /* The general limit is counted in Postgres like the sensitive ones: a limit
     that lives in one process is no limit at all once there are several. */
  app.use(
    '/api/v1',
    rateLimit({
      windowMs: 60_000,
      limit: env.generalRateLimit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
      keyGenerator: (req) => `general:${ipKeyGenerator(req.ip ?? 'unknown')}`,
      store: generalStore(),
    }),
  );

  app.use('/api/v1', sameOriginOnly);
  app.use('/api/v1', attachAuth);
  /* Everything under /me is one person's data: a shared cache must not keep it.
     The rule is set once here instead of in every route that remembers. */
  app.use('/api/v1/me', (_req, res, next) => {
    res.setHeader('cache-control', 'private, no-store');
    next();
  });
  app.use('/api/v1', refusePreviewWrites);
  /* A support session sees what the person sees; it does not spend their money,
     delete their records or change how they sign in (owner, 25 Dec 2026). */
  app.use('/api/v1', refuseWhenImpersonating);
  app.use('/api/v1', csrfProtection);
  app.use('/api/v1', healthRouter);
  /* First of all the routers: the till scans a card with no account on SAHL. */
  app.use('/api/v1', passCheckRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1/public', publicPagesRouter);
  app.use('/api/v1/verification', verificationRouter);
  /* The preview router sits first: it owns the way out of a preview, and the
     admin routers below it answer 403 while a preview session is on. */
  app.use('/api/v1/admin', previewRouter);
  app.use('/api/v1/admin', adminVerificationRouter);
  app.use('/api/v1/admin', adminOverviewRouter);
  app.use('/api/v1/admin', adminPhoneRouter);
  app.use('/api/v1/admin', adminOffersRouter);
  app.use('/api/v1/admin', adminReportsRouter);
  /* The assistant answers a guest too, so it is mounted above the routers that
     put a sign-in in front of every path they see. Below them it was asked for
     a session it does not need and refused with 401 (deploy review, 23 Dec
     2026). */
  /* A published review is public reading: the card on the catalogue and the
     page of the place must show the same number, and a guest has no session to
     sign in with. It sits above the routers that guard every path they see
     (review, 23 Dec 2026). */
  app.use('/api/v1', publicReviewsRouter);
  app.use('/api/v1', aiRouter);
  app.use('/api/v1', meReportsRouter);
  app.use('/api/v1', meLedgerRouter);
  app.use('/api/v1', serviceRouter);
  app.use('/api/v1/provider', providerComplaintsRouter);
  app.use('/api/v1/provider', providerRouter);
  app.use('/api/v1/provider', providerDashboardRouter);
  app.use('/api/v1/provider', providerOffersRouter);
  app.use('/api/v1/provider', cafeProviderRouter);
  app.use('/api/v1/admin', cafeAdminRouter);
  app.use('/api/v1/student', cafeStudentRouter);
  app.use('/api/v1', favoritesRouter);
  app.use('/api/v1', housingChatRouter);
  /* The same conversation for the shops: a student asking about a dish has
     somewhere to ask it (owner, 25 Dec 2026). */
  app.use('/api/v1', offerChatRouter);
  app.use('/api/v1', tripChatRouter);
  app.use('/api/v1', reviewsRouter);
  app.use('/api/v1', providerReviewsRouter);
  app.use('/api/v1/public', publicReviewsRouter);
  app.use('/api/v1/admin', adminReviewsRouter);
  app.use('/api/v1/admin', inboxRouter);
  app.use('/api/v1/admin', adminPagesRouter);
  app.use('/api/v1/provider', ownerInboxRouter);
  app.use('/api/v1/provider', providerImagesRouter);
  app.use('/api/v1', bookingRouter);
  app.use('/api/v1', complaintRouter);
  app.use('/api/v1', studentOptionsRouter);
  app.use('/api/v1/admin', adminUsersRouter);
  app.use('/api/v1/admin', adminCatalogRouter);
  app.use('/api/v1/admin', adminChartsRouter);
  app.use('/api/v1/provider/restaurant', restaurantChartsRouter);
  app.use('/api/v1/admin', adminComplaintRouter);
  app.use('/api/v1/me', dashboardRouter);
  app.use('/api/v1/me', accountRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
