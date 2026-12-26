import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { OpsShell, OpsSection } from '../../components/layout/OpsShell';
import { MessagesInbox } from '../../components/dashboard/MessagesInbox';

/** The student's conversations with drivers, in one place. */
export function StudentMessagesPage() {
  const { locale } = useLocale();
  const { state } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const account = state.status === 'signedIn' ? state.me.user : null;
  return (
    <OpsShell
      eyebrow={L('حسابي', 'My account')}
      title={L('الرسايل', 'Messages')}
      meta={account ? <span>{account.fullName}</span> : <span />}
      initials={account ? account.fullName.slice(0, 1) : undefined}
    >
      <p className="ops__note">
        <Link className="ops__act" to="/dashboard/student">{L('رجوع لحسابي', 'Back to my account')}</Link>
      </p>
      <OpsSection title={L('محادثاتك مع السواقين', 'Your conversations with drivers')}>
        <MessagesInbox side="student" />
      </OpsSection>
    </OpsShell>
  );
}
