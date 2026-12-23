import { useState, type FormEvent } from 'react';
import { PasswordReveal } from '../../components/ui/PasswordReveal';
import { Link } from 'react-router-dom';
import { Button, Input } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { AuthLayout, FormError } from './AuthLayout';

type Copy = readonly [string, string];

export function ForgotPasswordPage() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await catalogRequest('/auth/password/forgot', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: data.get('email') }),
      });
      setSent(true);
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.code === 'RATE_LIMITED'
          ? tx(['طلبت أكواد كتير. استنى شوية.', 'You asked for too many codes. Wait a little.'])
          : tx(['تعذر إرسال الطلب. جرب تاني.', 'Could not send the request. Try again.']),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={tx(['استعادة كلمة السر', 'Reset your password'])}
      subtitle={tx([
        'اكتب بريدك وهنبعت كود لإعادة التعيين لو الحساب موجود.',
        'Enter your email and we will send a reset code if the account exists.',
      ])}
      footer={
        <p>
          <Link to="/login">{tx(['رجوع لتسجيل الدخول', 'Back to sign in'])}</Link>
        </p>
      }
    >
      {sent ? (
        <div className="auth__notice" role="status">
          <p>
            {tx([
              'لو البريد ده عليه حساب، طلع له كود صالح ١٠ دقايق.',
              'If that email has an account, a code is waiting for it and it lasts ten minutes.',
            ])}
          </p>
          <p className="auth__aside">
            {tx([
              'المكتب لسه موصّلش خدمة بريد، فالكود بيتطبع عند المكتب — كلّمهم وهيدوهولك.',
              'The desk has no mail service connected yet, so the code is printed at the desk — ask them for it.',
            ])}
          </p>
          <Button variant="secondary" to="/reset-password">
            {tx(['عندي كود بالفعل', 'I already have a code'])}
          </Button>
        </div>
      ) : (
        <form className="auth__form" onSubmit={submit} noValidate>
          <Input name="email" type="email" label={tx(['البريد الإلكتروني', 'Email'])} autoComplete="email" dir="ltr" required />
          <FormError message={error} />
          <Button type="submit" block loading={busy}>
            {tx(['ابعت الكود', 'Send the code'])}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [showPassword, setShowPassword] = useState(false);
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await catalogRequest('/auth/password/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: data.get('email'),
          code: String(data.get('code') ?? '').trim(),
          password: data.get('password'),
        }),
      });
      setDone(true);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'VALIDATION_ERROR') {
        const details = (caught as ApiRequestError & { details?: unknown }).details;
        setError(
          Array.isArray(details) && details.length > 0
            ? tx(['راجع الكود وقواعد كلمة السر.', 'Check the code and the password rules.'])
            : tx(['الكود غلط أو انتهت صلاحيته.', 'That code is wrong or has expired.']),
        );
      } else {
        setError(tx(['تعذر تغيير كلمة السر. جرب تاني.', 'Could not change the password. Try again.']));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={tx(['كلمة سر جديدة', 'Set a new password'])}
      subtitle={tx([
        'الكود صالح عشر دقايق، وبعد التغيير كل الجلسات القديمة بتتقفل.',
        'The code is valid for ten minutes, and changing the password ends every older session.',
      ])}
      footer={
        <p>
          <Link to="/login">{tx(['رجوع لتسجيل الدخول', 'Back to sign in'])}</Link>
        </p>
      }
    >
      {done ? (
        <div className="auth__notice" role="status">
          <p>{tx(['كلمة السر اتغيرت. تقدر تدخل بيها دلوقتي.', 'Your password changed. You can sign in with it now.'])}</p>
          <Button to="/login">{tx(['تسجيل الدخول', 'Sign in'])}</Button>
        </div>
      ) : (
        <form className="auth__form" onSubmit={submit} noValidate>
          <Input name="email" type="email" label={tx(['البريد الإلكتروني', 'Email'])} autoComplete="email" dir="ltr" required />
          <Input
            name="code"
            label={tx(['الكود', 'Code'])}
            inputMode="numeric"
            maxLength={6}
            pattern="\d{6}"
            autoComplete="one-time-code"
            dir="ltr"
            required
          />
          <Input
            name="password"
            type={showPassword ? 'text' : 'password'}
            label={tx(['كلمة السر الجديدة', 'New password'])}
            hint={tx(['٨ حروف على الأقل، فيها حرف ورقم.', 'At least 8 characters, with a letter and a number.'])}
            autoComplete="new-password"
            required
            trailing={<PasswordReveal shown={showPassword} onToggle={() => setShowPassword((value) => !value)} />}
          />
          <FormError message={error} />
          <Button type="submit" block loading={busy}>
            {tx(['احفظ كلمة السر', 'Save the password'])}
          </Button>
          <p className="auth__aside">
            <Link to="/forgot-password">{tx(['محتاج كود جديد؟', 'Need a new code?'])}</Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
