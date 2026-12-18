import { BrowserRouter, Route, Routes } from 'react-router-dom';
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

          <Route
            path="/offers"
            element={
              <Planned title={["عروض الطلاب", "Student offers"]} subtitle={["العروض المعتمدة من الأنشطة في طنطا.", "Approved offers from businesses in Tanta."]} />
            }
          />
          <Route
            path="/transport"
            element={
              <Planned title={["المواصلات", "Transportation"]} subtitle={["رحلات بين طنطا والجامعة مع سائقين موثّقين.", "Rides between Tanta and the university with verified drivers."]} />
            }
          />
          <Route
            path="/housing"
            element={
              <Planned title={["السكن الطلابي", "Student housing"]} subtitle={["شقق وغرف للإيجار من ملاك تمت مراجعة مستنداتهم.", "Apartments and rooms from providers whose documents have been reviewed."]} />
            }
          />
          <Route
            path="/study-spots"
            element={
              <Planned title={["أماكن المذاكرة", "Study spots"]} subtitle={["مكتبات وكافيهات هادئة ومساحات عمل قريبة من الجامعة.", "Libraries, quiet cafes and workspaces near the university."]} />
            }
          />
          <Route
            path="/about"
            element={
              <Planned title={["من نحن", "About"]} subtitle={["سهل منصة خدمات الحياة الجامعية في طنطا.", "SAHL brings student services together in Tanta."]} />
            }
          />
          <Route
            path="/faq"
            element={
              <Planned title={["الأسئلة الشائعة", "FAQ"]} />
            }
          />
          <Route
            path="/contact"
            element={
              <Planned title={["تواصل معنا", "Contact"]} />
            }
          />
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
            path="/privacy"
            element={
              <Planned title={["سياسة الخصوصية", "Privacy policy"]} />
            }
          />
          <Route
            path="/terms"
            element={
              <Planned title={["الشروط والأحكام", "Terms and conditions"]} />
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
