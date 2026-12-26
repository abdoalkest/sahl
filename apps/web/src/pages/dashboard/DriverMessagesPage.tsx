import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { OpsShell, OpsSection } from '../../components/layout/OpsShell';
import { MessagesInbox } from '../../components/dashboard/MessagesInbox';

/** The driver's inbox: every student question, answered from one screen. */
export function DriverMessagesPage() {
  const { locale } = useLocale();
  const { state } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const account = state.status === 'signedIn' ? state.me.user : null;
  return (
    <OpsShell
      eyebrow={L('لوحة السائق', 'Driver desk')}
      title={L('الرسايل', 'Messages')}
      meta={account ? <span>{account.fullName}</span> : <span />}
      initials={account ? account.fullName.slice(0, 1) : undefined}
    >
      <p className="ops__note">
        <Link className="ops__act" to="/dashboard/driver">{L('رجوع للوحة السائق', 'Back to the driver desk')}</Link>
      </p>
      <OpsSection title={L('أسئلة الطلبة', 'Questions from students')}>
        <MessagesInbox side="driver" />
      </OpsSection>
    </OpsShell>
  );
}
