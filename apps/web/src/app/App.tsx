import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { SignInPage } from '../pages/auth/SignInPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { VerifyPage } from '../pages/auth/VerifyPage';
import { ForgotPasswordPage, ResetPasswordPage } from '../pages/auth/PasswordPages';
import { Spinner } from '../components/ui/primitives';
import { CatalogPage } from '../pages/public/CatalogPage';
import { Information } from '../pages/public/Information';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LocaleProvider, useLocale } from '../i18n/LocaleContext';
import { PublicShell } from '../components/layout/Shell';
import { HomePage } from '../pages/public/HomePage';
import { HomeV6 } from '../pages/public/HomeV6';
import { EditorialHome } from '../pages/public/variants/Editorial';
import { BlocksHome } from '../pages/public/variants/Blocks';
import { EngineeredHome } from '../pages/public/variants/Engineered';
import { SimplePage } from '../pages/public/SimplePage';
import { SearchPage } from '../pages/public/SearchPage';
import { AssistantPage } from '../pages/public/AssistantPage';
import { NotificationsPage } from '../pages/app/NotificationsPage';
import { SettingsPage } from '../pages/app/SettingsPage';
import { DesignSystemPage } from '../pages/design/DesignSystemPage';
import { VerificationPage } from '../pages/dashboard/VerificationPage';
import { AdminQueuePage } from '../pages/admin/AdminQueuePage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { StudentDayPage } from '../pages/dashboard/StudentDayPage';
import { AccountPage } from '../pages/dashboard/AccountPage';
import { DriverDashboardPage } from '../pages/dashboard/DriverDashboardPage';
import { PropertyDashboardPage } from '../pages/dashboard/PropertyDashboardPage';
import { RestaurantDashboardPage } from '../pages/dashboard/RestaurantDashboardPage';
import { AdminOverviewPage } from '../pages/admin/AdminOverviewPage';
import { CafesPage } from '../pages/public/CafesPage';
import { ComplaintsPage } from '../pages/app/ComplaintsPage';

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
        <Routes>
          <Route path="/" element={<HomeV6 />} />
          <Route path="/v5" element={<HomePage />} />
          <Route path="/search" element={<PublicShell><SearchPage /></PublicShell>} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/complaints" element={<RequireSignIn><ComplaintsPage /></RequireSignIn>} />
          <Route path="/settings" element={<SettingsPage />} />
          {import.meta.env.DEV && (<>
          <Route path="/d1" element={<EditorialHome />} />
          <Route path="/d2" element={<BlocksHome />} />
          <Route path="/d3" element={<EngineeredHome />} />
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
  if (!roles.includes(state.me.user.role)) {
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
