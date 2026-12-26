import { Suspense, lazy } from 'react';
import { SectionBoundary } from './SectionBoundary';
import { useEffect } from 'react';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { AuthProvider, useAuth, wasSignedOutOnPurpose } from '../auth/AuthContext';
import { Spinner } from '../components/ui/primitives';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { LocaleProvider, useLocale } from '../i18n/LocaleContext';
import { PublicShell } from '../components/layout/Shell';
import { HomeV6 } from '../pages/public/HomeV6';
import { SimplePage } from '../pages/public/SimplePage';
import { PageMeta } from './PageMeta';
import { Button } from '../components/ui/primitives';
import { ArrowForwardIcon } from '../components/icons';

/** Everything except the landing page and the shells arrives on demand, so the
 *  first screen does not wait for the dashboards and the design page. */
const SignInPage = lazy(() => import('../pages/auth/SignInPage').then((m) => ({ default: m.SignInPage })));
const RegisterPage = lazy(() => import('../pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const VerifyPage = lazy(() => import('../pages/auth/VerifyPage').then((m) => ({ default: m.VerifyPage })));
const ForgotPasswordPage = lazy(() => import('../pages/auth/PasswordPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('../pages/auth/PasswordPages').then((m) => ({ default: m.ResetPasswordPage })));
const CatalogPage = lazy(() => import('../pages/public/CatalogPage').then((m) => ({ default: m.CatalogPage })));
const Information = lazy(() => import('../pages/public/Information').then((m) => ({ default: m.Information })));
const SearchPage = lazy(() => import('../pages/public/SearchPage').then((m) => ({ default: m.SearchPage })));
const AssistantPage = lazy(() => import('../pages/public/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const StudyPassPage = lazy(() => import('../pages/public/StudyPassPage').then((m) => ({ default: m.StudyPassPage })));
const PassCheckPage = lazy(() => import('../pages/public/PassCheckPage').then((m) => ({ default: m.PassCheckPage })));
const NotificationsPage = lazy(() => import('../pages/app/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('../pages/app/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ComplaintsPage = lazy(() => import('../pages/app/ComplaintsPage').then((m) => ({ default: m.ComplaintsPage })));
const DesignSystemPage = lazy(() => import('../pages/design/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })));
const VerificationPage = lazy(() => import('../pages/dashboard/VerificationPage').then((m) => ({ default: m.VerificationPage })));
const AdminQueuePage = lazy(() => import('../pages/admin/AdminQueuePage').then((m) => ({ default: m.AdminQueuePage })));
const StudentDayPage = lazy(() => import('../pages/dashboard/StudentDayPage').then((m) => ({ default: m.StudentDayPage })));
const AccountPage = lazy(() => import('../pages/dashboard/AccountPage').then((m) => ({ default: m.AccountPage })));
const SavedPage = lazy(() => import('../pages/dashboard/SavedPage').then((m) => ({ default: m.SavedPage })));
const ReceiptPage = lazy(() => import('../pages/app/ReceiptPage').then((m) => ({ default: m.ReceiptPage })));
const StudentOrderPage = lazy(() => import('../pages/dashboard/StudentOrderPage').then((m) => ({ default: m.StudentOrderPage })));
const StudentLedgerPage = lazy(() => import('../pages/dashboard/StudentLedgerPage').then((m) => ({ default: m.StudentLedgerPage })));
const StudentProfilePage = lazy(() => import('../pages/dashboard/StudentProfilePage').then((m) => ({ default: m.StudentProfilePage })));
const MfaPromptHost = lazy(() => import('../pages/dashboard/SecondFactor').then((m) => ({ default: m.MfaPromptHost })));
const JoinPage = lazy(() => import('../pages/public/JoinPage').then((m) => ({ default: m.JoinPage })));
const DriverDashboardPage = lazy(() => import('../pages/dashboard/DriverDashboardPage').then((m) => ({ default: m.DriverDashboardPage })));
const DriverRidesPage = lazy(() => import('../pages/dashboard/DriverRidesPage').then((m) => ({ default: m.DriverRidesPage })));
const StudentReviewsPage = lazy(() => import('../pages/dashboard/StudentReviewsPage').then((m) => ({ default: m.StudentReviewsPage })));
const StudentMessagesPage = lazy(() => import('../pages/dashboard/StudentMessagesPage').then((m) => ({ default: m.StudentMessagesPage })));
const DriverMessagesPage = lazy(() => import('../pages/dashboard/DriverMessagesPage').then((m) => ({ default: m.DriverMessagesPage })));
const PropertyDashboardPage = lazy(() => import('../pages/dashboard/PropertyDashboardPage').then((m) => ({ default: m.PropertyDashboardPage })));
const RestaurantDashboardPage = lazy(() => import('../pages/dashboard/RestaurantDashboardPage').then((m) => ({ default: m.RestaurantDashboardPage })));
const AdminOverviewPage = lazy(() => import('../pages/admin/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage })));
const CafesPage = lazy(() => import('../pages/public/CafesPage').then((m) => ({ default: m.CafesPage })));
const FloatingAssistant = lazy(() => import('../components/layout/FloatingAssistant').then((m) => ({ default: m.FloatingAssistant })));

type Localized = readonly [string, string];

/** What a route shows while its chunk is on its way.
 *
 * A spinner with no visible text reads as a white page: the only label was for
 * screen readers, so a slow connection looked like a broken site (review,
 * 23 Dec 2026). These are grey bars in the shape of the page that is coming. */
function RouteLoading() {
  return (
    <div className="route-loading" aria-busy="true">
      <div className="container container--narrow">
        <div className="route-loading__bar route-loading__bar--title" />
        <div className="route-loading__bar" />
        <div className="route-loading__bar route-loading__bar--short" />
        <div className="route-loading__bar" />
        <div className="route-loading__bar route-loading__bar--short" />
      </div>
    </div>
  );
}

/** A wrong address, said plainly, with the way back. */
function NotFound() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  return (
    <PublicShell>
      <div className="page-head">
        <div className="container container--narrow">
          <h1 className="page-head__title">{ar ? 'الصفحة مش موجودة' : 'This page does not exist'}</h1>
          <p className="page-head__subtitle">
            {ar
              ? 'الرابط اللي فتحته مش على سهل. يمكن يكون قديم أو فيه حرف غلط.'
              : 'The address you opened is not on SAHL. It may be old, or one letter off.'}
          </p>
          <Button variant="secondary" to="/" trailing={<ArrowForwardIcon size={16} />}>
            {ar ? 'ارجع للرئيسية' : 'Back to the home page'}
          </Button>
        </div>
      </div>
    </PublicShell>
  );
}

function Planned({ title, subtitle }: { title: Localized; subtitle?: Localized }) {
  const { locale } = useLocale();
  const i = locale === 'ar' ? 0 : 1;
  return <PublicShell><SimplePage title={title[i]} subtitle={subtitle?.[i]} /></PublicShell>;
}

export function App() {
  return (
    <LocaleProvider>
      <AuthProvider>
      <BrowserRouter>
        <ScrollLocation />
        <PageMeta />
        <Suspense fallback={null}><MfaPromptHost /></Suspense>
        <Suspense fallback={<RouteLoading />}>
        <SectionBoundary>
        <Routes>
          <Route path="/" element={<HomeV6 />} />
          <Route path="/search" element={<PublicShell><SearchPage /></PublicShell>} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/complaints" element={<RequireSignIn><ComplaintsPage /></RequireSignIn>} />
          <Route path="/settings" element={<SettingsPage />} />
          {import.meta.env.DEV && (<>
          <Route
            path="/design"
            element={
              <PublicShell>
                <DesignSystemPage />
              </PublicShell>
            }
          />
          </>)}
          <Route path="/dashboard/student" element={<RequireRole role="STUDENT"><StudentDayPage /></RequireRole>} />
          <Route path="/dashboard/student/profile" element={<RequireRole role="STUDENT"><StudentProfilePage /></RequireRole>} />
          {/* The dashboard's figures are doors: each one opens the rows it
              counted (owner, 23 Dec 2026). */}
          {(['requests','bookings','orders','discounts','places'] as const).map((kind) => (
            <Route
              key={kind}
              path={`/dashboard/student/${kind}`}
              element={<RequireRole role="STUDENT"><StudentLedgerPage kind={kind} /></RequireRole>}
            />
          ))}
          {/* Rides are the bookings ledger; anyone who types the older name
              lands there instead of on a 404 (deploy review, 25 Dec 2026). */}
          <Route path="/dashboard/student/verification" element={<Navigate to="/dashboard/verification" replace />} />
          <Route path="/dashboard/student/rides" element={<Navigate to="/dashboard/student/bookings" replace />} />
          <Route path="/dashboard/student/saved" element={<RequireRole role="STUDENT"><SavedPage /></RequireRole>} />
          <Route path="/receipt/order/:id" element={<RequireRole role="STUDENT"><ReceiptPage kind="order" /></RequireRole>} />
          <Route path="/receipt/ride/:id" element={<RequireRole role="STUDENT"><ReceiptPage kind="ride" /></RequireRole>} />
          {/* One order, opened: its stages with their times. */}
          <Route
            path="/dashboard/student/orders/:id"
            element={<RequireRole role="STUDENT"><StudentOrderPage /></RequireRole>}
          />
          <Route path="/dashboard/account" element={<RequireAuth><AccountPage /></RequireAuth>} />
          <Route path="/dashboard/driver" element={<RequireRole role="DRIVER"><DriverDashboardPage /></RequireRole>} />
          <Route path="/dashboard/driver/rides" element={<RequireRole role="DRIVER"><DriverRidesPage /></RequireRole>} />
          <Route path="/dashboard/driver/messages" element={<RequireRole role="DRIVER"><DriverMessagesPage /></RequireRole>} />
          <Route path="/dashboard/student/reviews" element={<RequireRole role="STUDENT"><StudentReviewsPage /></RequireRole>} />
          <Route path="/dashboard/student/messages" element={<RequireRole role="STUDENT"><StudentMessagesPage /></RequireRole>} />
          <Route path="/dashboard/property" element={<RequireRole role="PROPERTY_OWNER"><PropertyDashboardPage /></RequireRole>} />
          <Route path="/dashboard/restaurant" element={<RequireRole role="RESTAURANT_OWNER"><RestaurantDashboardPage /></RequireRole>} />
          <Route path="/dashboard" element={<DashboardHome />} />
          <Route path="/dashboard/admin" element={<RequireRole role="ADMIN"><AdminOverviewPage /></RequireRole>} />
          <Route path="/dashboard/admin/:section" element={<RequireRole role="ADMIN"><AdminOverviewPage /></RequireRole>} />
          <Route
            path="/dashboard/verification"
            element={
              <RequireAnyRole roles={['STUDENT', 'DRIVER', 'PROPERTY_OWNER', 'RESTAURANT_OWNER']}>
                <VerificationPage />
              </RequireAnyRole>
            }
          />
          <Route path="/admin/queue" element={<RequireRole role="ADMIN"><AdminQueuePage /></RequireRole>} />
          {/* People type /admin. It used to land on the 404 page. */}
          <Route path="/admin" element={<Navigate to="/dashboard/admin" replace />} />

          {(['offers','transport','housing','study-spots'] as const).flatMap(service => [
            <Route key={service} path={`/${service}`} element={<PublicShell><CatalogPage service={service}/></PublicShell>} />,
            <Route key={`${service}-detail`} path={`/${service}/:id`} element={<PublicShell><CatalogPage service={service}/></PublicShell>} />,
          ])}
          {(['about','services','faq','contact','privacy','terms','refunds','transport-policy','payment-policy','ai'] as const).map(page =>
            <Route key={page} path={`/${page}`} element={<PublicShell><Information page={page}/></PublicShell>} />,
          )}
          <Route path="/cafes" element={<PublicShell><CafesPage /></PublicShell>} />
          {/* The study-place discount card: a screen to show at the counter, not
              a booking (owner, 25 Dec 2026). */}
          <Route path="/study-spots/:id/pass" element={<PublicShell><StudyPassPage /></PublicShell>} />
          {/* The counter scans the card and lands here. */}
          <Route path="/pass/check" element={<PublicShell><PassCheckPage /></PublicShell>} />
          <Route path="/login" element={<SignInPage />} />
          {/* People type these. A "Page not found" where a sign-in belongs is a
              dead end for anyone who guessed the address (review, 22 Dec 2026). */}
          <Route path="/signin" element={<Navigate to="/login" replace />} />
          <Route path="/sign-in" element={<Navigate to="/login" replace />} />
          <Route path="/signup" element={<Navigate to="/register" replace />} />
          <Route path="/sign-up" element={<Navigate to="/register" replace />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/join" element={<JoinPage />} />
          {/* People type these two. Both used to answer 200 with an empty shell,
              which reads as a broken site rather than a wrong address (review,
              23 Dec 2026). */}
          <Route path="/rides" element={<Navigate to="/transport" replace />} />
          <Route path="/verification" element={<Navigate to="/dashboard/verification" replace />} />
          <Route
            path="*"
            element={
              /* A wrong address is a wrong address. It used to read "this page
                 is not built yet, SAHL ships in stages", which sounds like a
                 planned page rather than a broken link (review, 23 Dec 2026). */
              <NotFound />
            }
          />
        </Routes>
        </SectionBoundary>
        </Suspense>
        <Suspense fallback={null}><FloatingAssistant /></Suspense>
      </BrowserRouter>
      </AuthProvider>
    </LocaleProvider>
  );
}

/**
 * A guarded area. The API is the authority on every request; this only keeps a
 * signed-out visitor from staring at a shell that will never fill.
 */
function RequireAnyRole({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <RouteLoading />
    );
  }
  if (state.status === 'signedOut') {
    if (wasSignedOutOnPurpose()) return <Navigate to="/" replace />;
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  /* A student who was approved as a driver or a landlord keeps his student
     account and opens the provider area through the profile he holds. */
  const held = state.me.user.providerRoles ?? [];
  const allowed = roles.includes(state.me.user.role) || roles.some((role) => held.includes(role as never));
  if (!allowed) {
    return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
  }
  return <>{children}</>;
}

/** `/dashboard` on its own is not a page: it is the question "where does this
 *  account live?". A signed-in visitor lands on their own desk instead of the
 *  not-found screen a bare link used to give them (review, 22 Dec 2026). */
function DashboardHome() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <RouteLoading />;
  if (state.status === 'signedOut') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
}

function RequireSignIn({ children }: { children: React.ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <RouteLoading />
    );
  }
  if (state.status === 'signedOut') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return <>{children}</>;
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <RouteLoading />
    );
  }
  if (state.status === 'signedOut') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return <>{children}</>;
}

/* One rule for every gated area: the role on the account, or a provider profile
   the desk approved. A student who was approved as a driver keeps his student
   account, so the driver area opens through the profile he holds. */
function RequireRole({ role, children }: { role: Role; children: React.ReactNode }) {
  return <RequireAnyRole roles={[role]}>{children}</RequireAnyRole>;
}

function ScrollLocation() {
  const {pathname,hash}=useLocation();
  useEffect(()=>{if(hash){document.getElementById(hash.slice(1))?.scrollIntoView();}else{window.scrollTo({top:0,behavior:'instant'});}},[pathname,hash]);
  return null;
}
