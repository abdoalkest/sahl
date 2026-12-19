import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH } from '@sahl/shared';
import { Button, Input } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { AuthLayout, FormError } from './AuthLayout';

type Copy = readonly [string, string];

export function SignInPage() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === 'signedIn') {
    return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const user = await signIn(String(data.get('email') ?? ''), String(data.get('password') ?? ''));
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/') ? next : ROLE_HOME_PATH[user.role], { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError
          ? caught.code === 'RATE_LIMITED'
            ? tx(['محاولات كتير. استنى شوية وجرب تاني.', 'Too many attempts. Wait a moment and try again.'])
            : caught.code === 'UNAUTHORIZED'
              ? tx(['البريد أو كلمة السر مش صح.', 'That email or password is not correct.'])
              : tx(['تعذر تسجيل الدخول. جرب تاني.', 'Could not sign you in. Try again.'])
          : tx(['تعذر تسجيل الدخول. جرب تاني.', 'Could not sign you in. Try again.']),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={tx(['تسجيل الدخول', 'Sign in'])}
      subtitle={tx(['ادخل على حسابك في سهل.', 'Sign in to your SAHL account.'])}
      footer={
        <p>
          {tx(['معندكش حساب؟', 'No account yet?'])}{' '}
          <Link to="/register">{tx(['أنشئ حساب', 'Create one'])}</Link>
        </p>
      }
    >
      <form className="auth__form" onSubmit={submit} noValidate>
        <Input
          name="email"
          type="email"
          label={tx(['البريد الإلكتروني', 'Email'])}
          autoComplete="email"
          dir="ltr"
          required
        />
        <Input
          name="password"
          type="password"
          label={tx(['كلمة السر', 'Password'])}
          autoComplete="current-password"
          required
        />
        <FormError message={error} />
        <Button type="submit" block loading={busy}>
          {tx(['دخول', 'Sign in'])}
        </Button>
        <Button variant="secondary" block to="/forgot-password">
          {tx(['نسيت كلمة السر؟', 'Forgot your password?'])}
        </Button>
        <p className="auth__aside">
          {tx([
            'هنبعت كود على بريدك، تدخله وتختار كلمة سر جديدة.',
            'We email you a code, you enter it, and choose a new password.',
          ])}
        </p>
      </form>
    </AuthLayout>
  );
}
