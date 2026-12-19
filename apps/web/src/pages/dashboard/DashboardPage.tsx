import type { Role } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { ShieldIcon } from '../../components/icons';
import { Badge, Button } from '../../components/ui/primitives';
import { DataTable, EmptyState, type Column } from '../../components/ui/patterns';
import {
  DASHBOARD_TITLE_KEY,
  type NavItem,
} from '../../components/layout/dashboardNav';
import {
  DashboardSection,
  DashboardShell,
  DashboardStatGrid,
} from '../../components/layout/Shell';
import { AccountPanel, SessionsPanel, VerificationPanel } from './AccountSections';
import { AdminOffersPanel } from './AdminOffersPanel';
import { useAuth } from '../../auth/AuthContext';

type Stat = { ar: string; en: string };
type SectionConfig = {
  key: string;
  title: { ar: string; en: string };
  description: { ar: string; en: string };
  columns: Array<{ key: string; header: { ar: string; en: string }; width?: string }>;
};

const STATS: Record<Role, Stat[]> = {
  STUDENT: [
    { ar: 'الحجوزات القادمة', en: 'Upcoming bookings' },
    { ar: 'الطلبات الحالية', en: 'Current orders' },
    { ar: 'الإشعارات غير المقروءة', en: 'Unread notifications' },
    { ar: 'المفضلة', en: 'Favourites' },
  ],
  DRIVER: [
    { ar: 'طلبات حجز جديدة', en: 'New booking requests' },
    { ar: 'رحلات قادمة', en: 'Upcoming rides' },
    { ar: 'رحلات مكتملة', en: 'Completed rides' },
    { ar: 'متوسط التقييم', en: 'Average rating' },
  ],
  PROPERTY_OWNER: [
    { ar: 'عقارات منشورة', en: 'Published properties' },
    { ar: 'قيد المراجعة', en: 'In review' },
    { ar: 'طلبات سكن جديدة', en: 'New housing requests' },
    { ar: 'عقارات مؤجرة', en: 'Rented properties' },
  ],
  RESTAURANT_OWNER: [
    { ar: 'طلبات جديدة', en: 'New orders' },
    { ar: 'قيد التجهيز', en: 'Preparing' },
    { ar: 'عروض معتمدة', en: 'Approved offers' },
    { ar: 'مبيعات مسجلة', en: 'Recorded sales' },
  ],
  ADMIN: [
    { ar: 'طلبات توثيق معلقة', en: 'Pending verifications' },
    { ar: 'شكاوى مفتوحة', en: 'Open complaints' },
    { ar: 'مستخدمون', en: 'Users' },
    { ar: 'عروض فعالة', en: 'Active offers' },
  ],
};

const SECTIONS: Record<Role, SectionConfig[]> = {
  STUDENT: [
    {
      key: 'bookings',
      title: { ar: 'حجوزاتي القادمة', en: 'My upcoming bookings' },
      description: {
        ar: 'حجوزات المواصلات القادمة وحالة كل حجز.',
        en: 'Upcoming rides and the current status of each seat booking.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'type', header: { ar: 'النوع', en: 'Type' } },
        { key: 'when', header: { ar: 'الموعد', en: 'When' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
    {
      key: 'orders',
      title: { ar: 'طلبات العروض', en: 'Offer orders' },
      description: {
        ar: 'كل طلب مرتبط بعرض محدد، بحالة طلب وحالة دفع منفصلتين.',
        en: 'Every order belongs to one offer, with its order status and payment status kept apart.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'business', header: { ar: 'النشاط', en: 'Business' } },
        { key: 'total', header: { ar: 'الإجمالي', en: 'Total' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
        { key: 'payment', header: { ar: 'الدفع', en: 'Payment' } },
      ],
    },
  ],
  DRIVER: [
    {
      key: 'requests',
      title: { ar: 'طلبات الحجز', en: 'Booking requests' },
      description: {
        ar: 'الطلبات الجديدة على رحلاتك، مع عدد المقاعد المطلوبة.',
        en: 'New requests on your rides, with the number of seats asked for.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'student', header: { ar: 'الطالب', en: 'Student' } },
        { key: 'trip', header: { ar: 'الرحلة', en: 'Ride' } },
        { key: 'seats', header: { ar: 'المقاعد', en: 'Seats' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
    {
      key: 'rides',
      title: { ar: 'رحلاتي', en: 'My rides' },
      description: {
        ar: 'الرحلة بتظهر للطلاب بعد اعتماد توثيقك وتوثيق السيارة.',
        en: 'A ride becomes visible to students after your verification and the vehicle are approved.',
      },
      columns: [
        { key: 'route', header: { ar: 'المسار', en: 'Route' } },
        { key: 'depart', header: { ar: 'الموعد', en: 'Departure' } },
        { key: 'seats', header: { ar: 'المقاعد', en: 'Seats' } },
        { key: 'price', header: { ar: 'سعر المقعد', en: 'Seat price' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
  ],
  PROPERTY_OWNER: [
    {
      key: 'properties',
      title: { ar: 'عقاراتي', en: 'My properties' },
      description: {
        ar: 'العقار بيتنشر بعد مراجعة مستند الملكية أو حق التأجير.',
        en: 'A property goes live after its ownership or rental-right documents are reviewed.',
      },
      columns: [
        { key: 'title', header: { ar: 'العقار', en: 'Property' } },
        { key: 'area', header: { ar: 'المنطقة', en: 'Area' } },
        { key: 'rent', header: { ar: 'الإيجار', en: 'Rent' } },
        { key: 'status', header: { ar: 'حالة النشر', en: 'Status' } },
        { key: 'availability', header: { ar: 'التوفر', en: 'Availability' } },
      ],
    },
    {
      key: 'requests',
      title: { ar: 'طلبات السكن', en: 'Housing requests' },
      description: {
        ar: 'الطلبات الواردة على عقاراتك، والتواصل بيتم من خلال المنصة.',
        en: 'Requests that arrive on your properties; contact happens through the platform.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'property', header: { ar: 'العقار', en: 'Property' } },
        { key: 'student', header: { ar: 'الطالب', en: 'Student' } },
        { key: 'moveIn', header: { ar: 'تاريخ الانتقال', en: 'Move-in' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
  ],
  RESTAURANT_OWNER: [
    {
      key: 'orders',
      title: { ar: 'الطلبات', en: 'Orders' },
      description: {
        ar: 'الطلب بيدخل جديد، وبعدها بيتقبل ويتجهز ويبقى جاهز، وبعدها في الطريق أو مكتمل حسب طريقة الاستلام.',
        en: 'An order arrives new, then is accepted, prepared and marked ready, then out for delivery or completed depending on fulfillment.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'customer', header: { ar: 'الطالب', en: 'Student' } },
        { key: 'fulfillment', header: { ar: 'الاستلام', en: 'Fulfillment' } },
        { key: 'total', header: { ar: 'الإجمالي', en: 'Total' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
        { key: 'payment', header: { ar: 'الدفع', en: 'Payment' } },
      ],
    },
    {
      key: 'offers',
      title: { ar: 'العروض والأكل', en: 'Offers and food' },
      description: {
        ar: 'اللي بتنشره من هنا هو اللي الطالب بيشوفه ويطلبه. مفيش صفحة مطعم ولا منيو منفصل.',
        en: 'What you publish here is exactly what a student sees and orders. There is no restaurant page and no separate menu.',
      },
      columns: [
        { key: 'title', header: { ar: 'العرض', en: 'Offer' } },
        { key: 'price', header: { ar: 'السعر', en: 'Price' } },
        { key: 'window', header: { ar: 'المدة', en: 'Validity' } },
        { key: 'status', header: { ar: 'الاعتماد', en: 'Approval' } },
      ],
    },
  ],
  ADMIN: [
    {
      key: 'verification',
      title: { ar: 'طلبات التوثيق المعلقة', en: 'Pending verification requests' },
      description: {
        ar: 'كل قرار بيتسجل باسم الأدمن ووقته وسببه، وملاحظات المراجعة الداخلية مش بتظهر للمستخدم.',
        en: 'Every decision records the admin, the time and the reason; internal review notes never reach the user.',
      },
      columns: [
        { key: 'user', header: { ar: 'الحساب', en: 'Account' } },
        { key: 'role', header: { ar: 'الدور', en: 'Role' } },
        { key: 'submitted', header: { ar: 'تاريخ التقديم', en: 'Submitted' } },
        { key: 'documents', header: { ar: 'المستندات', en: 'Documents' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
    {
      key: 'complaints',
      title: { ar: 'الشكاوى والبلاغات', en: 'Complaints and reports' },
      description: {
        ar: 'الشكاوى المفتوحة، مع الإجراء المسجل على كل واحدة.',
        en: 'Open complaints, with the recorded action on each one.',
      },
      columns: [
        { key: 'reference', header: { ar: 'الرقم المرجعي', en: 'Reference' } },
        { key: 'target', header: { ar: 'الجهة', en: 'Target' } },
        { key: 'category', header: { ar: 'النوع', en: 'Category' } },
        { key: 'status', header: { ar: 'الحالة', en: 'Status' } },
      ],
    },
  ],
};

export function DashboardPage({ role }: { role: Role }) {
  const { t, pick, locale } = useLocale();
  const stats = STATS[role];
  const sections = SECTIONS[role];
  const activeKey = sections[0]?.key ?? 'overview';

  const empty = (
    <EmptyState
      compact
      icon={<ShieldIcon size={22} />}
      title={t('dash.noData')}
      body={t('dash.noDataBody')}
    />
  );

  const { state } = useAuth();
  const account = state.status === 'signedIn' ? state.me.user : null;
  const verification = state.status === 'signedIn' ? state.me.verification : null;
  const studentReady = account ? account.emailVerified && account.phoneVerified : false;
  const verificationLabel = account?.role === 'STUDENT'
    ? studentReady
      ? locale === 'ar' ? 'الحساب مؤكد' : 'Account confirmed'
      : locale === 'ar' ? 'فيه بيانات مش مؤكدة' : 'Some details unconfirmed'
    : verification
    ? verification.status === 'VERIFIED'
      ? locale === 'ar' ? 'موثّق' : 'Verified'
      : verification.status === 'REJECTED'
        ? locale === 'ar' ? 'مرفوض' : 'Rejected'
        : verification.status === 'SUSPENDED'
          ? locale === 'ar' ? 'موقوف' : 'Suspended'
          : locale === 'ar' ? 'قيد المراجعة' : 'In review'
    : locale === 'ar' ? 'لم يُقدَّم' : 'Not submitted';

  const L2 = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  return (
    <DashboardShell
      role={role}
      activeKey={activeKey}
      title={t(DASHBOARD_TITLE_KEY[role])}
      subtitle={account ? account.fullName : t('dash.shellNote')}
      actions={
        <>
          <Badge
            tone={
              account?.role === 'STUDENT'
                ? studentReady ? 'success' : 'warning'
                : verification?.status === 'VERIFIED' ? 'success' : 'neutral'
            }
            dot
          >
            {account?.role === 'STUDENT' ? '' : `${t('dash.verificationState')}: `}
            {verificationLabel}
          </Badge>
          {(!account?.emailVerified || !account?.phoneVerified) && (
            <Badge tone="warning" dot>
              {locale === 'ar' ? 'فيه بيانات مش مؤكدة' : 'Some details are not confirmed'}
            </Badge>
          )}
        </>
      }
    >
      {role === 'ADMIN' && (
        <DashboardSection
          title={L2('تجربة العميل', 'The customer side')}
          description={L2(
            'افتح الموقع زي أي طالب، وشوف اللي هو شايفه. ترجع للوحة من «حسابي» في نفس الناف.',
            'Open the site as any student would and see what they see. Come back to the desk from My account in the same bar.',
          )}
        >
          <div className="ops__act">
            <Button to="/">{L2('جرّب كواجهة الطالب', 'Try the customer view')}</Button>
            <Button variant="secondary" to="/offers">{L2('شوف صفحة العروض', 'See the offers page')}</Button>
          </div>
        </DashboardSection>
      )}
      <AccountPanel />
      <VerificationPanel />
      {role === 'ADMIN' && <AdminOffersPanel />}
      <SessionsPanel />
      <DashboardStatGrid items={stats.map((stat) => ({ label: pick(stat), hint: t('dash.noData') }))} />

      {sections.map((section) => (
        <DashboardSection
          key={section.key}
          title={pick(section.title)}
          description={pick(section.description)}
        >
          <DataTable<Record<string, string>>
            columns={section.columns.map<Column<Record<string, string>>>((column) => ({
              key: column.key,
              header: pick(column.header),
              render: (row) => row[column.key] ?? '—',
              width: column.width,
            }))}
            rows={[]}
            getRowId={(row) => row.id ?? 'row'}
            empty={empty}
          />
        </DashboardSection>
      ))}
    </DashboardShell>
  );
}

export type { NavItem };
