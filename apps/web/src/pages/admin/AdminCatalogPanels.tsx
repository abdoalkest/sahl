import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { OpsEmpty, OpsSection } from '../../components/layout/OpsShell';
import { catalogRequest, ApiRequestError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { statusText } from '../../lib/statusText';

/**
 * The three lists the admin sidebar offers: orders, study spots and businesses.
 *
 * Each of these tabs used to render nothing at all — the section key was in the
 * sidebar and no panel answered it, so the desk opened "Orders" and read an
 * empty screen with a header on top (review, 23 Dec 2026). Every figure here is
 * a row that exists, and an empty list says so in words.
 */

const STATUS_AR: Record<string, string> = {
  NEW: 'جديد',
  ACCEPTED: 'متقبل',
  PREPARING: 'بيتجهز',
  READY: 'جاهز',
  OUT_FOR_DELIVERY: 'في الطريق',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغي',
};
const STATUS_EN: Record<string, string> = {
  NEW: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'On the way',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const VERIFY_AR: Record<string, string> = {
  VERIFIED: 'موثّق',
  PENDING_REVIEW: 'مستني مراجعة',
  UNDER_REVIEW: 'تحت المراجعة',
  REJECTED: 'مرفوض',
  SUSPENDED: 'موقوف',
  NOT_SUBMITTED: 'مش متقدّم',
};
const VERIFY_EN: Record<string, string> = {
  VERIFIED: 'Verified',
  PENDING_REVIEW: 'Waiting review',
  UNDER_REVIEW: 'In review',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
  NOT_SUBMITTED: 'Not submitted',
};

const SPOT_AR: Record<string, string> = { DRAFT: 'مسودة', PUBLISHED: 'منشور', ARCHIVED: 'مؤرشف', HIDDEN: 'مخفي' };
const SPOT_EN: Record<string, string> = { DRAFT: 'Draft', PUBLISHED: 'Published', ARCHIVED: 'Archived', HIDDEN: 'Hidden' };

type OrderRow = {
  id: string;
  reference: string;
  status: string;
  total: string | null;
  preview: boolean;
  createdAt: string;
  fulfillment: string;
  student: string;
  business: string;
  businessName: string;
  lines: number;
};

type BusinessRow = {
  id: string;
  name: string;
  nameEn: string | null;
  area: string;
  type: string;
  verification: string;
  active: boolean;
  createdAt: string;
  owner: string;
  ownerEmail: string;
  offers: number;
  orders: number;
};

type SpotRow = {
  id: string;
  name: string;
  nameEn: string | null;
  area: string;
  category: string;
  status: string;
  priceFrom: string | null;
  nearUniversity: boolean;
  createdAt: string;
  owner: string | null;
  hours: number;
};

function when(iso: string, locale: 'ar' | 'en'): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function useList<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await catalogRequest<T>(path));
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Could not read this list.');
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error };
}

export function AdminOrdersPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const { data, error } = useList<{ total: number; byStatus: Array<{ status: string; count: number }>; orders: OrderRow[] }>('/admin/orders');

  return (
    <OpsSection
      title={L('طلبات الأكل', 'Food orders')}
      note={
        data
          ? `${data.total} ${L('طلب على المنصة', 'orders on the platform')} · ${data.byStatus
              .map((row) => `${statusText(locale === 'ar' ? STATUS_AR : STATUS_EN, row.status, locale)} ${row.count}`)
              .join(' · ')}`
          : undefined
      }
    >
      {error && <p className="ops__error">{error}</p>}
      {!data && !error && <p className="ops__state-line">{L('بنقرا الطلبات…', 'Reading the orders…')}</p>}
      {data && data.orders.length === 0 && (
        <OpsEmpty title={L('مفيش طلبات لسه', 'No orders yet')} note={L('أول طلب من أي مطعم هيظهر هنا بحالته.', 'The first order from any restaurant appears here with its status.')} />
      )}
      {data && data.orders.length > 0 && (
        <div className="ops__tablewrap">
          <table className="ops__table">
            <thead>
              <tr>
                <th>{L('الطلب', 'Order')}</th>
                <th>{L('المطعم', 'Business')}</th>
                <th>{L('الطالب', 'Student')}</th>
                <th>{L('الإجمالي', 'Total')}</th>
                <th>{L('الحالة', 'Status')}</th>
                <th>{L('الوقت', 'Time')}</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((row) => (
                <tr key={row.id}>
                  <td data-label={L('الطلب', 'Order')}>
                    {row.reference}
                    {row.preview && <span className="ops__tag">{L('تجربة', 'preview')}</span>}
                  </td>
                  <td data-label={L('المطعم', 'Business')}>{locale === 'ar' ? row.businessName : row.business}</td>
                  <td data-label={L('الطالب', 'Student')}>{row.student}</td>
                  <td data-label={L('الإجمالي', 'Total')}>{row.total ? formatMoney(row.total, locale) : '—'}</td>
                  <td data-label={L('الحالة', 'Status')}>
                    <span className={`ops__pill ops__pill--${row.status.toLowerCase()}`}>
                      {statusText(locale === 'ar' ? STATUS_AR : STATUS_EN, row.status, locale)}
                    </span>
                  </td>
                  <td data-label={L('الوقت', 'Time')}>{when(row.createdAt, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </OpsSection>
  );
}

export function AdminBusinessesPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const { data, error } = useList<{ total: number; active: number; restaurants: BusinessRow[] }>('/admin/restaurants');

  return (
    <OpsSection
      title={L('الأنشطة المسجلة', 'Registered businesses')}
      note={data ? `${data.active} ${L('منشور من', 'active of')} ${data.total}` : undefined}
    >
      {error && <p className="ops__error">{error}</p>}
      {!data && !error && <p className="ops__state-line">{L('بنقرا الأنشطة…', 'Reading the businesses…')}</p>}
      {data && data.restaurants.length === 0 && (
        <OpsEmpty title={L('مفيش أنشطة مسجلة', 'No businesses registered')} note={L('أول مطعم أو كافيه يسجّل هيظهر هنا.', 'The first restaurant or cafe to register appears here.')} />
      )}
      {data && data.restaurants.length > 0 && (
        <div className="ops__tablewrap">
          <table className="ops__table">
            <thead>
              <tr>
                <th>{L('النشاط', 'Business')}</th>
                <th>{L('المنطقة', 'Area')}</th>
                <th>{L('صاحبه', 'Owner')}</th>
                <th>{L('التوثيق', 'Verification')}</th>
                <th>{L('عروض', 'Offers')}</th>
                <th>{L('طلبات', 'Orders')}</th>
                <th>{L('الحالة', 'State')}</th>
              </tr>
            </thead>
            <tbody>
              {data.restaurants.map((row) => (
                <tr key={row.id}>
                  <td data-label={L('النشاط', 'Business')}>{locale === 'ar' ? row.name : row.nameEn ?? row.name}</td>
                  <td data-label={L('المنطقة', 'Area')}>{row.area}</td>
                  <td data-label={L('صاحبه', 'Owner')}>{row.owner}</td>
                  <td data-label={L('التوثيق', 'Verification')}>{locale === 'ar' ? VERIFY_AR[row.verification] ?? row.verification : VERIFY_EN[row.verification] ?? row.verification}</td>
                  <td data-label={L('عروض', 'Offers')}>{row.offers}</td>
                  <td data-label={L('طلبات', 'Orders')}>{row.orders}</td>
                  <td data-label={L('الحالة', 'State')}>{row.active ? L('منشور', 'Active') : L('متوقف', 'Not active')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </OpsSection>
  );
}

export function AdminStudySpotsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const { data, error } = useList<{ total: number; studySpots: SpotRow[] }>('/admin/study-spots');

  return (
    <OpsSection
      title={L('أماكن المذاكرة', 'Study spots')}
      note={data ? `${data.total} ${L('مكان مسجّل', 'places listed')}` : undefined}
    >
      {error && <p className="ops__error">{error}</p>}
      {!data && !error && <p className="ops__state-line">{L('بنقرا الأماكن…', 'Reading the study spots…')}</p>}
      {data && data.studySpots.length === 0 && (
        <OpsEmpty title={L('مفيش أماكن مذاكرة', 'No study spots')} note={L('أول مكان يتضاف هيظهر هنا.', 'The first place added appears here.')} />
      )}
      {data && data.studySpots.length > 0 && (
        <div className="ops__tablewrap">
          <table className="ops__table">
            <thead>
              <tr>
                <th>{L('المكان', 'Place')}</th>
                <th>{L('المنطقة', 'Area')}</th>
                <th>{L('النوع', 'Type')}</th>
                <th>{L('من', 'From')}</th>
                <th>{L('مواعيد', 'Hours')}</th>
                <th>{L('الحالة', 'State')}</th>
              </tr>
            </thead>
            <tbody>
              {data.studySpots.map((row) => (
                <tr key={row.id}>
                  <td data-label={L('المكان', 'Place')}>{locale === 'ar' ? row.name : row.nameEn ?? row.name}</td>
                  <td data-label={L('المنطقة', 'Area')}>{row.area}</td>
                  <td data-label={L('النوع', 'Type')}>{row.category}</td>
                  <td data-label={L('من', 'From')}>{row.priceFrom ? formatMoney(row.priceFrom, locale) : '—'}</td>
                  <td data-label={L('مواعيد', 'Hours')}>{row.hours > 0 ? row.hours : L('مش مسجلة', 'not recorded')}</td>
                  <td data-label={L('الحالة', 'State')}>{statusText(locale === 'ar' ? SPOT_AR : SPOT_EN, row.status, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </OpsSection>
  );
}
