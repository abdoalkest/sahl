import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH } from '@sahl/shared';
import { Button, Input } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { AuthLayout, FormError } from './AuthLayout';
import { PasswordReveal } from '../../components/ui/PasswordReveal';

type Copy = readonly [string, string];

export function SignInPage() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state, signIn, answerChallenge } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState<{ id: string; email: string } | null>(null);
  const [code, setCode] = useState('');

  if (state.status === 'signedIn') {
    return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
  }

  async function answer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      const user = await answerChallenge(challenge.id, code.trim());
      const next = new URLSearchParams(location.search).get('next');
      /* A student arrives on the site, not on a desk: the home page is where the
       work starts, and «حسابي» in the bar is the way back to the profile. The
       other roles still land on their own desk, which is their work. */
      const home = ROLE_HOME_PATH[user.role];
      navigate(next && next.startsWith('/') ? next : home, { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.code === 'MFA_CODE_INVALID'
          ? tx(['الكود مش صح أو انتهت صلاحيته. جرّب الكود اللي في التطبيق دلوقتي، أو كود استرجاع.', 'That code is wrong or expired. Try the code on screen now, or a recovery code.'])
          : caught instanceof ApiRequestError && caught.code === 'RATE_LIMITED'
            ? tx(['محاولات كتير. ابدأ الدخول من الأول.', 'Too many tries. Start the sign-in again.'])
            : tx(['الدخول ما تمّش. جرّب تاني.', 'Signing in did not go through. Try again.']),
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    /* An empty field is the form's own business: asking the server about it costs
       a round trip and answers with a message about a password nobody typed
       (review, 23 Dec 2026). */
    const problems: { email?: string; password?: string } = {};
    if (!email) problems.email = tx(['اكتب بريدك.', 'Type your email.']);
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.email = tx(['الشكل مش صح، مثلاً name@mail.com.', 'That does not look like an email, for example name@mail.com.']);
    if (!password) problems.password = tx(['اكتب كلمة السر.', 'Type your password.']);
    setFieldError(problems);
    if (Object.keys(problems).length > 0) {
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const answer = await signIn(email, password);
      /* A desk account stops here: the password was right, the code is next. */
      if ('mfaRequired' in answer) {
        setChallenge({ id: answer.challengeId, email: String(data.get('email') ?? '') });
        return;
      }
      const next = new URLSearchParams(location.search).get('next');
      const home = ROLE_HOME_PATH[answer.role];
      navigate(next && next.startsWith('/') ? next : home, { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError
          ? caught.code === 'RATE_LIMITED'
            ? tx(['محاولات كتير. استنى شوية وجرب تاني.', 'Too many attempts. Wait a moment and try again.'])
            : caught.code === 'UNAUTHORIZED'
              ? tx([
                  'البريد أو كلمة السر مش صح. راجع الباسورد، أو اختار «نسيت كلمة السر» تحت.',
                  'That email or password is not correct. Check the password, or use "Forgot your password?" below.',
                ])
              : tx(['تعذر تسجيل الدخول. جرب تاني.', 'Could not sign you in. Try again.'])
          : tx(['تعذر تسجيل الدخول. جرب تاني.', 'Could not sign you in. Try again.']),
      );
    } finally {
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <AuthLayout
        title={tx(['الكود من تطبيق المصادقة', 'The code from your authenticator'])}
        subtitle={tx([
          `كلمة السر صح لحساب ${challenge.email}. المكتب بيسأل عن الكود التاني قبل ما يفتح.`,
          `The password is right for ${challenge.email}. The desk asks for its second factor before it opens.`,
        ])}
      >
        <form className="auth__form" onSubmit={answer} noValidate>
          <Input
            name="code"
            label={tx(['الكود، أو واحد من أكواد الاسترجاع', 'The code, or one of your recovery codes'])}
            value={code}
            onChange={(event) => setCode(event.target.value.trim())}
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            autoFocus
            required
            error={error ?? undefined}
          />
          <Button type="submit" block loading={busy} disabled={code.length < 6}>
            {tx(['افتح الجلسة', 'Open the session'])}
          </Button>
          <Button
            variant="ghost"
            block
            onClick={() => {
              setChallenge(null);
              setCode('');
              setError(null);
            }}
          >
            {tx(['ابدأ الدخول من الأول', 'Start the sign-in again'])}
          </Button>
        </form>
      </AuthLayout>
    );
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
          error={fieldError.email}
        />
        <Input
          name="password"
          type={showPassword ? 'text' : 'password'}
          label={tx(['كلمة السر', 'Password'])}
          autoComplete="current-password"
          required
          error={fieldError.password}
          trailing={
            <PasswordReveal shown={showPassword} onToggle={() => setShowPassword((value) => !value)} />
          }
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
