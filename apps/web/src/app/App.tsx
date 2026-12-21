import { Suspense, lazy } from 'react';
import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { Spinner } from '../components/ui/primitives';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LocaleProvider, useLocale } from '../i18n/LocaleContext';
import { PublicShell } from '../components/layout/Shell';
import { HomeV6 } from '../pages/public/HomeV6';
import { SimplePage } from '../pages/public/SimplePage';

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
const NotificationsPage = lazy(() => import('../pages/app/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('../pages/app/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ComplaintsPage = lazy(() => import('../pages/app/ComplaintsPage').then((m) => ({ default: m.ComplaintsPage })));
const DesignSystemPage = lazy(() => import('../pages/design/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })));
const VerificationPage = lazy(() => import('../pages/dashboard/VerificationPage').then((m) => ({ default: m.VerificationPage })));
const AdminQueuePage = lazy(() => import('../pages/admin/AdminQueuePage').then((m) => ({ default: m.AdminQueuePage })));
const StudentDayPage = lazy(() => import('../pages/dashboard/StudentDayPage').then((m) => ({ default: m.StudentDayPage })));
const AccountPage = lazy(() => import('../pages/dashboard/AccountPage').then((m) => ({ default: m.AccountPage })));
const DriverDashboardPage = lazy(() => import('../pages/dashboard/DriverDashboardPage').then((m) => ({ default: m.DriverDashboardPage })));
const PropertyDashboardPage = lazy(() => import('../pages/dashboard/PropertyDashboardPage').then((m) => ({ default: m.PropertyDashboardPage })));
const RestaurantDashboardPage = lazy(() => import('../pages/dashboard/RestaurantDashboardPage').then((m) => ({ default: m.RestaurantDashboardPage })));
const AdminOverviewPage = lazy(() => import('../pages/admin/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage })));
const CafesPage = lazy(() => import('../pages/public/CafesPage').then((m) => ({ default: m.CafesPage })));

type Localized = readonly [string, string];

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
        <Suspense fallback={<div className="route-loading"><Spinner label="Loading" /></div>}>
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
          <Route path="/dashboard/account" element={<RequireAuth><AccountPage /></RequireAuth>} />
          <Route path="/dashboard/driver" element={<RequireRole role="DRIVER"><DriverDashboardPage /></RequireRole>} />
          <Route path="/dashboard/property" element={<RequireRole role="PROPERTY_OWNER"><PropertyDashboardPage /></RequireRole>} />
          <Route path="/dashboard/restaurant" element={<RequireRole role="RESTAURANT_OWNER"><RestaurantDashboardPage /></RequireRole>} />
          <Route path="/dashboard/admin" element={<RequireRole role="ADMIN"><AdminOverviewPage /></RequireRole>} />
          <Route
            path="/dashboard/verification"
            element={
              <RequireAnyRole roles={['DRIVER', 'PROPERTY_OWNER', 'RESTAURANT_OWNER']}>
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
          <Route path="/login" element={<SignInPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/join"
            element={
              <Planned title={["انضم كمقدم خدمة", "Join as a provider"]} subtitle={["قدّم طلب توثيق، وبعد الموافقة يفتح النشر.", "Providers will be able to publish after verification."]} />
            }
          />
          <Route
            path="*"
            element={
              <Planned title={["الصفحة غير موجودة", "Page not found"]} subtitle={["الرابط اللي فتحته مش موجود على سهل.", "This link does not exist on SAHL."]} />
            }
          />
        </Routes>
        </Suspense>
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
      <div className="auth-loading">
        <Spinner label="Loading" />
      </div>
    );
  }
  if (state.status === 'signedOut') {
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

function RequireSignIn({ children }: { children: React.ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <div className="auth-loading">
        <Spinner label="Loading" />
      </div>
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
      <div className="auth-loading">
        <Spinner label="Loading" />
      </div>
    );
  }
  if (state.status === 'signedOut') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return <>{children}</>;
}

function RequireRole({ role, children }: { role: Role; children: React.ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <div className="auth-loading">
        <Spinner label="Loading" />
      </div>
    );
  }
  if (state.status === 'signedOut') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (state.me.user.role !== role) {
    return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
  }
  return <>{children}</>;
}

function ScrollLocation() {
  const {pathname,hash}=useLocation();
  useEffect(()=>{if(hash){document.getElementById(hash.slice(1))?.scrollIntoView();}else{window.scrollTo({top:0,behavior:'instant'});}},[pathname,hash]);
  return null;
}
