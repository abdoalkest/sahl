import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button } from '../../components/ui/primitives';
import { OpsShell, OpsSection } from '../../components/layout/OpsShell';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

/**
 * What the account owes its owner: a copy of everything held about them, and a
 * way to close it. The copy is a file they keep; closing hides them from the
 * site at once and leaves the financial record behind, which the page says
 * plainly instead of pretending everything is erased.
 */
export function AccountPage() {
  const { locale } = useLocale();
  const { state: authState, signOut } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const user = authState.status === 'signedIn' ? authState.me.user : null;
  const [exporting, setExporting] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<{ hidden: Record<string, number>; kept: Record<string, number> } | null>(null);

  async function exportData() {
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`${BASE_URL}/me/data-export`, { credentials: 'include', headers: { accept: 'application/json' } });
      if (!response.ok) throw new ApiRequestError('INTERNAL_ERROR', L('التصدير ما تمّش.', 'The export did not go through.'), response.status);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sahl-data-${user?.id ?? 'account'}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(L('الملف اتنزّل على جهازك.', 'The file is on your device.'));
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('التصدير ما تمّش.', 'The export did not go through.'));
    } finally {
      setExporting(false);
    }
  }

  async function closeAccount() {
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await catalogRequest<{
        account: { hidden: Record<string, number>; kept: Record<string, number> };
      }>('/me/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      setClosed(result.account);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الحذف ما تمّش.', 'That did not go through.'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <OpsShell
      eyebrow={L('حسابي', 'My account')}
      title={user?.fullName ?? L('حسابي', 'My account')}
      initials={(user?.fullName ?? 'س').trim().charAt(0)}
      meta={<span>{L('بياناتك وحسابك', 'Your data and your account')}</span>}
      status={{ text: user?.role === 'STUDENT' ? L('طالب', 'Student') : L('حساب', 'Account'), tone: 'quiet' }}
    >
      <OpsSection
        title={L('نسخة من بياناتي', 'A copy of my data')}
        note={L(
          'ملف JSON فيه حسابك وحجوزاتك وأوردراتك ومراجعاتك ومفضلتك ورسائلك وجلساتك. مستندات التوثيق بتظهر بنوعها وحالتها بس، مش صورتها.',
          'A JSON file with your account, bookings, orders, reviews, saved items, messages and sessions. Verification documents appear by type and status only, never as images.',
        )}
      >
        <div className="ops__arow">
          <Button onClick={() => void exportData()} loading={exporting}>{L('نزّل بياناتي', 'Download my data')}</Button>
        </div>
      </OpsSection>

      <OpsSection
        title={L('إغلاق الحساب', 'Close the account')}
        note={L(
          'الإغلاق بيمنع الدخول فورًا وبيمسح ظهورك من الموقع (مراجعاتك ووحداتك ورحلاتك). الحجوزات والأوردرات بتفضل كسجل مالي، ومفيش حذف نهائي فوري للسجلات دي.',
          'Closing stops sign-in at once and takes you off the public side: your reviews, your listings, your rides. Bookings and orders stay as a financial record; those rows are not erased immediately.',
        )}
      >
        {closed ? (
          <div className="account__closed">
            <p>{L('الحساب اتقفل، وخرجت من كل الأجهزة.', 'The account is closed and you are signed out everywhere.')}</p>
            <p className="ops__rowmeta">
              {L(
                `اتشال من الموقع: ${closed.hidden.reviews} مراجعة و${closed.hidden.listings} إعلان و${closed.hidden.rides} رحلة. فضل كسجل: ${closed.kept.orders} أوردر و${closed.kept.reservations} حجز و${closed.kept.rideBookings} حجز رحلة.`,
                `Hidden: ${closed.hidden.reviews} reviews, ${closed.hidden.listings} listings, ${closed.hidden.rides} rides. Kept as a record: ${closed.kept.orders} orders, ${closed.kept.reservations} bookings, ${closed.kept.rideBookings} ride bookings.`,
              )}
            </p>
            <div className="ops__arow">
              <Button onClick={() => void signOut()}>{L('تمام، اخرجني', 'Done, sign me out')}</Button>
            </div>
          </div>
        ) : (
          <div className="account__danger">
            <label className="ops__field">
              <span>{L('اكتب DELETE للتأكيد', 'Type DELETE to confirm')}</span>
              <input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} dir="ltr" placeholder="DELETE" />
            </label>
            <Button variant="secondary" disabled={confirmText.trim() !== 'DELETE'} loading={deleting} onClick={() => void closeAccount()}>
              {L('اقفل حسابي', 'Close my account')}
            </Button>
          </div>
        )}
      </OpsSection>

      {notice && <p className="ops__notice">{notice}</p>}
      {error && <p className="ops__error">{error}</p>}
    </OpsShell>
  );
}
