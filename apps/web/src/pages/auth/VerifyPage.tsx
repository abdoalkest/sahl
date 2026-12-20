import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH } from '@sahl/shared';
import { Badge, Button, Input } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { AuthLayout, DevCodeNote, FormError } from './AuthLayout';

type Copy = readonly [string, string];
type Purpose = 'EMAIL_VERIFICATION' | 'PHONE_VERIFICATION';

export function VerifyPage() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state, devCodes, confirmCode, resendCode } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Purpose | null>(null);

  if (state.status === 'loading') {
    return (
      <AuthLayout title={tx(['جاري التحقق', 'Checking your session'])}>
        <p className="auth__notice-line">{tx(['لحظة…', 'One moment…'])}</p>
      </AuthLayout>
    );
  }
  if (state.status === 'signedOut') return <Navigate to="/login" replace />;

  const { user } = state.me;
  /* A student is done once the email is confirmed; the mobile is the
     provider's line, confirmed at the admin desk. */
  const both = user.emailVerified && (user.role === 'STUDENT' || user.phoneVerified);

  async function submit(purpose: Purpose, form: HTMLFormElement) {
    const code = String(new FormData(form).get('code') ?? '').trim();
    setBusy(purpose);
    setError(null);
    try {
      await confirmCode(purpose, code);
      form.reset();
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.code === 'VALIDATION_ERROR'
          ? tx(['الكود مش صح أو انتهت صلاحيته.', 'That code is wrong or has expired.'])
          : caught instanceof ApiRequestError && caught.code === 'RATE_LIMITED'
            ? tx(['محاولات كتير. اطلب كود جديد.', 'Too many attempts. Ask for a new code.'])
            : tx(['تعذر التحقق. جرب تاني.', 'Could not confirm. Try again.']),
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <AuthLayout
      title={tx(['أكد بريدك وموبايلك', 'Confirm your email and mobile'])}
      subtitle={tx([
        'التأكيد بيحمي حسابك، وبيعتمد عليه قبل الحجز أو الطلب.',
        'Confirmation protects your account and is required before booking or ordering.',
      ])}
      footer={
        both ? (
          <Button block onClick={() => navigate(ROLE_HOME_PATH[user.role], { replace: true })}>
            {tx(['افتح لوحتي', 'Open my dashboard'])}
          </Button>
        ) : undefined
      }
    >
      <div className="auth__verify">
        <section className="auth__verify-block">
          <header>
            <h2>{tx(['البريد الإلكتروني', 'Email'])}</h2>
            {user.emailVerified ? (
              <Badge tone="success" dot>{tx(['مؤكد', 'Confirmed'])}</Badge>
            ) : (
              <Badge tone="warning" dot>{tx(['مش مؤكد', 'Not confirmed'])}</Badge>
            )}
          </header>
          <p className="auth__mono" dir="ltr">{user.email}</p>
          {!user.emailVerified && (
            <form
              className="auth__code"
              onSubmit={(event) => {
                event.preventDefault();
                void submit('EMAIL_VERIFICATION', event.currentTarget);
              }}
            >
              <Input name="code" label={tx(['الكود', 'Code'])} inputMode="numeric" maxLength={6} pattern="\d{6}" dir="ltr" required />
              <div className="auth__code-actions">
                <Button type="submit" loading={busy === 'EMAIL_VERIFICATION'}>
                  {tx(['تأكيد', 'Confirm'])}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void resendCode('EMAIL_VERIFICATION').catch(() => setError(tx(['تعذر إرسال كود جديد.', 'Could not send a new code.'])))}
                >
                  {tx(['ابعت كود تاني', 'Send another code'])}
                </Button>
              </div>
            </form>
          )}
        </section>

        <section className="auth__verify-block">
          <header>
            <h2>{tx(['رقم الموبايل', 'Mobile number'])}</h2>
            {user.phoneVerified ? (
              <Badge tone="success" dot>{tx(['مؤكد', 'Confirmed'])}</Badge>
            ) : (
              <Badge tone="warning" dot>{tx(['مش مؤكد', 'Not confirmed'])}</Badge>
            )}
          </header>
          <p className="auth__mono" dir="ltr">{user.phone}</p>
          {!user.phoneVerified && (
            <form
              className="auth__code"
              onSubmit={(event) => {
                event.preventDefault();
                void submit('PHONE_VERIFICATION', event.currentTarget);
              }}
            >
              <Input name="code" label={tx(['الكود', 'Code'])} inputMode="numeric" maxLength={6} pattern="\d{6}" dir="ltr" required />
              <div className="auth__code-actions">
                <Button type="submit" loading={busy === 'PHONE_VERIFICATION'}>
                  {tx(['تأكيد', 'Confirm'])}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void resendCode('PHONE_VERIFICATION').catch(() => setError(tx(['تعذر إرسال كود جديد.', 'Could not send a new code.'])))}
                >
                  {tx(['ابعت كود تاني', 'Send another code'])}
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>

      <FormError message={error} />
      <DevCodeNote codes={devCodes} />
      {!both && (
        <p className="auth__aside">
          <Button variant="ghost" onClick={() => navigate(ROLE_HOME_PATH[user.role], { replace: true })}>
            {tx(['أكمل بعدين', 'Do this later'])}
          </Button>
        </p>
      )}
    </AuthLayout>
  );
}
