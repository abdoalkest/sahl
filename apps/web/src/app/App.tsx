import { useEffect } from 'react';
import { CatalogPage } from '../pages/public/CatalogPage';
import { Information } from '../pages/public/Information';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LocaleProvider, useLocale } from '../i18n/LocaleContext';
import { PublicShell } from '../components/layout/Shell';
import { HomePage } from '../pages/public/HomePage';
import { SimplePage } from '../pages/public/SimplePage';
import { DesignSystemPage } from '../pages/design/DesignSystemPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';

type Localized = readonly [string, string];

function Planned({ title, subtitle }: { title: Localized; subtitle?: Localized }) {
  const { locale } = useLocale();
  const i = locale === 'ar' ? 0 : 1;
  return <PublicShell><SimplePage title={title[i]} subtitle={subtitle?.[i]} /></PublicShell>;
}

export function App() {
  return (
    <LocaleProvider>
      <BrowserRouter>
        <ScrollLocation />
        <Routes>
          <Route
            path="/"
            element={
              <PublicShell>
                <HomePage />
              </PublicShell>
            }
          />
          {import.meta.env.DEV && (<>
          <Route
            path="/design"
            element={
              <PublicShell>
                <DesignSystemPage />
              </PublicShell>
            }
          />
          <Route path="/dashboard/student" element={<DashboardPage role="STUDENT" />} />
          <Route path="/dashboard/driver" element={<DashboardPage role="DRIVER" />} />
          <Route path="/dashboard/property" element={<DashboardPage role="PROPERTY_OWNER" />} />
          <Route path="/dashboard/restaurant" element={<DashboardPage role="RESTAURANT_OWNER" />} />
          <Route path="/dashboard/admin" element={<DashboardPage role="ADMIN" />} />

          </>)}

          {(['offers','transport','housing','study-spots'] as const).flatMap(service => [
            <Route key={service} path={`/${service}`} element={<PublicShell><CatalogPage service={service}/></PublicShell>} />,
            <Route key={`${service}-detail`} path={`/${service}/:id`} element={<PublicShell><CatalogPage service={service}/></PublicShell>} />,
          ])}
          {(['about','services','faq','contact','privacy','terms','transport-policy','payment-policy','ai'] as const).map(page =>
            <Route key={page} path={`/${page}`} element={<PublicShell><Information page={page}/></PublicShell>} />,
          )}
          <Route
            path="/login"
            element={
              <Planned title={["تسجيل الدخول", "Sign in"]} />
            }
          />
          <Route
            path="/register"
            element={
              <Planned title={["إنشاء حساب", "Create account"]} subtitle={["لكل دور نموذج تسجيل مختلف: طالب، سائق، صاحب سكن، صاحب نشاط.", "Separate registration forms are planned for students, drivers, property owners and businesses."]} />
            }
          />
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
    </LocaleProvider>
  );
}

function ScrollLocation() {
  const {pathname,hash}=useLocation();
  useEffect(()=>{if(hash){document.getElementById(hash.slice(1))?.scrollIntoView();}else{window.scrollTo({top:0,behavior:'instant'});}},[pathname,hash]);
  return null;
}
