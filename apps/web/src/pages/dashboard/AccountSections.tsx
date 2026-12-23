import { useState, type FormEvent } from 'react';
import { PasswordReveal } from '../../components/ui/PasswordReveal';
import { ROLE_LABELS } from '@sahl/shared';
import { Badge, Button, Input } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { DashboardSection } from '../../components/layout/Shell';

type Copy = readonly [string, string];

const VERIFICATION_COPY: Record<string, Copy> = {
  NOT_SUBMITTED: ['لم يُقدَّم', 'Not submitted'],
  PENDING_REVIEW: ['قيد المراجعة', 'Waiting for review'],
  UNDER_REVIEW: ['تحت المراجعة', 'In review'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['مطلوب مستندات إضافية', 'More documents needed'],
  VERIFIED: ['موثّق', 'Verified'],
  REJECTED: ['مرفوض', 'Rejected'],
  SUSPENDED: ['موقوف', 'Suspended'],
};

export function AccountPanel() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state } = useAuth();
  const [changing, setChanging] = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (state.status !== 'signedIn') return null;
  const { user } = state.me;
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'Africa/Cairo',
  });

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setMessage(null);
    try {
      await catalogRequest('/auth/password/change', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          currentPassword: data.get('currentPassword'),
          password: data.get('password'),
        }),
      });
      setMessage({ tone: 'ok', text: tx(['كلمة السر اتغيرت، وباقي الجلسات اتقفلت.', 'Password changed, and your other sessions were ended.']) });
      setChanging(false);
      event.currentTarget.reset();
    } catch (caught) {
      setMessage({
        tone: 'error',
        text:
          caught instanceof ApiRequestError && caught.code === 'VALIDATION_ERROR'
            ? tx(['كلمة السر الحالية غلط أو الجديدة مش مطابقة للقواعد.', 'The current password is wrong, or the new one breaks the rules.'])
            : tx(['تعذر تغيير كلمة السر. جرب تاني.', 'Could not change the password. Try again.']),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardSection
      title={tx(['حسابي', 'My account'])}
      description={tx([
        'بيانات الحساب اللي اتسجلت بيها، وحالة تأكيدها.',
        'The details on this account and whether each one is confirmed.',
      ])}
      actions={
        <Button variant="ghost" onClick={() => setChanging((value) => !value)}>
          {tx(['تغيير كلمة السر', 'Change password'])}
        </Button>
      }
    >
      <dl className="sahl-facts">
        <div>
          <dt>{tx(['الاسم', 'Name'])}</dt>
          <dd>{user.fullName}</dd>
        </div>
        <div>
          <dt>{tx(['نوع الحساب', 'Account type'])}</dt>
          <dd>{ROLE_LABELS[user.role][locale]}</dd>
        </div>
        <div>
          <dt>{tx(['البريد الإلكتروني', 'Email'])}</dt>
          <dd>
            <span dir="ltr">{user.email}</span>{' '}
            {user.emailVerified ? (
              <Badge tone="success">{tx(['مؤكد', 'Confirmed'])}</Badge>
            ) : (
              <Badge tone="warning">{tx(['مش مؤكد', 'Not confirmed'])}</Badge>
            )}
          </dd>
        </div>
        <div>
          <dt>{tx(['الموبايل', 'Mobile'])}</dt>
          <dd>
            <span dir="ltr">{user.phone}</span>{' '}
            <span className="sahl-muted">{tx(['بيانات تواصل', 'Contact only'])}</span>
          </dd>
        </div>
        <div>
          <dt>{tx(['تاريخ التسجيل', 'Joined'])}</dt>
          <dd>{date.format(new Date(user.createdAt))}</dd>
        </div>
        <div>
          <dt>{tx(['آخر دخول', 'Last sign-in'])}</dt>
          <dd>{user.lastLoginAt ? date.format(new Date(user.lastLoginAt)) : '—'}</dd>
        </div>
      </dl>

      {!user.emailVerified && (
        <p className="sahl-inline-note">
          <Badge tone="warning" dot>
            {tx(['فيه بيانات مش مؤكدة', 'Something is not confirmed yet'])}
          </Badge>
          <Button variant="secondary" size="sm" to="/verify">
            {tx(['أكدها دلوقتي', 'Confirm now'])}
          </Button>
        </p>
      )}

      {changing && (
        <form className="sahl-inline-form" onSubmit={changePassword} noValidate>
          <Input
            name="currentPassword"
            type={showCurrent ? 'text' : 'password'}
            label={tx(['كلمة السر الحالية', 'Current password'])}
            autoComplete="current-password"
            required
            trailing={<PasswordReveal shown={showCurrent} onToggle={() => setShowCurrent((value) => !value)} />}
          />
          <Input
            name="password"
            type={showNew ? 'text' : 'password'}
            label={tx(['كلمة السر الجديدة', 'New password'])}
            hint={tx(['٨ حروف على الأقل، فيها حرف ورقم.', 'At least 8 characters, with a letter and a number.'])}
            autoComplete="new-password"
            required
            trailing={<PasswordReveal shown={showNew} onToggle={() => setShowNew((value) => !value)} />}
          />
          <div className="sahl-inline-form__actions">
            <Button type="submit" loading={busy}>
              {tx(['احفظ', 'Save'])}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setChanging(false)}>
              {tx(['إلغاء', 'Cancel'])}
            </Button>
          </div>
        </form>
      )}

      {message && (
        <p className={message.tone === 'ok' ? 'sahl-inline-note sahl-inline-note--ok' : 'sahl-inline-note sahl-inline-note--error'} role="status">
          {message.text}
        </p>
      )}

    </DashboardSection>
  );
}

export function VerificationPanel() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state } = useAuth();
  if (state.status !== 'signedIn') return null;
  const { user, verification, business } = state.me;
  const needsVerification = user.role !== 'STUDENT';
  const status = verification?.status ?? (needsVerification ? 'NOT_SUBMITTED' : null);

  return (
    <DashboardSection
      title={tx(['التوثيق', 'Verification'])}
      description={
        needsVerification
          ? tx([
              'النشر بيتفتح بعد مراجعة الإدارة للمستندات. مفيش حاجة بتظهر للطلاب قبل الموافقة.',
              'Publishing opens after the team reviews your documents. Nothing is shown to students before approval.',
            ])
          : tx([
              'الطالب بيتأكد من البريد والموبايل قبل الحجز أو الطلب.',
              'A student confirms email and mobile before booking or ordering.',
            ])
      }
    >
      {status ? (
        <p className="sahl-inline-note">
          <Badge tone={status === 'VERIFIED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning'} dot>
            {tx(VERIFICATION_COPY[status] ?? [status, status])}
          </Badge>
          {verification?.decisionReason && <span>{verification.decisionReason}</span>}
        </p>
      ) : (
        <p className="sahl-inline-note">
          <Badge tone="success" dot>
            {tx(['مفيش توثيق مطلوب للطالب', 'No document review is required for students'])}
          </Badge>
        </p>
      )}
      {business && (
        <p className="sahl-inline-note">
          <span>{business.name}</span>
          <Badge tone={business.verificationStatus === 'VERIFIED' ? 'success' : 'warning'} dot>
            {tx(VERIFICATION_COPY[business.verificationStatus] ?? [business.verificationStatus, business.verificationStatus])}
          </Badge>
        </p>
      )}
    </DashboardSection>
  );
}

export function SessionsPanel() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  if (state.status !== 'signedIn') return null;
  const date = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });

  async function revoke(id: string) {
    setBusy(true);
    await catalogRequest(`/auth/sessions/${id}`, { method: 'DELETE' }).catch(() => undefined);
    await refresh();
    setBusy(false);
  }

  return (
    <DashboardSection
      title={tx(['الأجهزة المسجلة', 'Signed-in devices'])}
      description={tx([
        'كل جلسة ليها سجل، وتقدر تقفل أي واحدة مش عارفها.',
        'Every session is recorded, and you can end any one you do not recognise.',
      ])}
      actions={
        state.me.sessions.length > 1 ? (
          <Button
            variant="secondary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              await catalogRequest('/auth/sessions/revoke-others', { method: 'POST' }).catch(() => undefined);
              await refresh();
              setBusy(false);
            }}
          >
            {tx(['اقفل الباقي', 'End the others'])}
          </Button>
        ) : undefined
      }
    >
      <ul className="sahl-sessions">
        {state.me.sessions.map((session) => (
          <li key={session.id}>
            <div>
              <p className="sahl-sessions__agent">{session.userAgent ?? tx(['جهاز غير معروف', 'Unknown device'])}</p>
              <p className="sahl-sessions__meta">
                {date.format(new Date(session.createdAt))}
                {session.ipAddress ? ` · ${session.ipAddress}` : ''}
              </p>
            </div>
            {session.current ? (
              <Badge tone="success" dot>{tx(['الجلسة دي', 'This session'])}</Badge>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => void revoke(session.id)}>
                {tx(['اقفل', 'End'])}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </DashboardSection>
  );
}
