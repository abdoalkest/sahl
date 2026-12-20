import { useEffect, useState, type FormEvent } from 'react';
import { Button, Input, Select } from '../../components/ui/primitives';
import { ErrorState, LoadingState } from '../../components/ui/patterns';
import { PublicShell } from '../../components/layout/Shell';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type MyProfile } from '../../lib/api';

const ROLE: Record<string, [string, string]> = {
  STUDENT: ['طالب', 'Student'],
  DRIVER: ['سائق', 'Driver'],
  PROPERTY_OWNER: ['صاحب عقار', 'Property owner'],
  RESTAURANT_OWNER: ['صاحب مطعم أو كافيه', 'Restaurant owner'],
  ADMIN: ['إدارة', 'Admin'],
};

function Settings() {
  const { locale, setLocale } = useLocale();
  const ar = locale === 'ar';
  const { user, refresh } = useAuth();
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; profile?: MyProfile; message?: string }>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .profile()
      .then((answer) => alive && setState({ status: 'ready', profile: answer.profile }))
      .catch((error: ApiRequestError) => alive && setState({ status: 'error', message: error.message }));
    return () => {
      alive = false;
    };
  }, []);

  if (!user) {
    return (
      <div className="container page-body">
        <ErrorState
          title={ar ? 'سجّل دخولك الأول' : 'Sign in first'}
          body={ar ? 'إعدادات الحساب بتاعة صاحب الحساب بس.' : 'Account settings belong to the account owner.'}
          retryLabel={ar ? 'دخول' : 'Sign in'}
          onRetry={() => {
            window.location.href = '/login?next=%2Fsettings';
          }}
        />
      </div>
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure(null);
    setSaved(false);
    try {
      await api.updateProfile({
        fullName: String(form.get('fullName') ?? ''),
        preferredLocale: String(form.get('preferredLocale') ?? 'AR') as 'AR' | 'EN',
      });
      await refresh();
      setSaved(true);
    } catch (error) {
      setFailure(error instanceof ApiRequestError ? error.message : ar ? 'ماحصلش حفظ.' : 'The change did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container page-body settings">
      {state.status === 'loading' && <LoadingState label={ar ? 'بنقرا حسابك…' : 'Reading your account…'} />}
      {state.status === 'error' && (
        <ErrorState title={ar ? 'الحساب مش راضي يفتح' : 'Your account did not load'} body={state.message ?? ''} retryLabel={ar ? 'جرّب تاني' : 'Try again'} onRetry={() => window.location.reload()} />
      )}
      {state.status === 'ready' && state.profile && (
        <>
          <section className="settings__block" aria-labelledby="settings-identity">
            <h2 id="settings-identity">{ar ? 'بياناتك' : 'Your details'}</h2>
            <dl className="settings__facts">
              <div>
                <dt>{ar ? 'البريد' : 'Email'}</dt>
                <dd dir="ltr">{state.profile.email}</dd>
              </div>
              <div>
                <dt>{ar ? 'الموبايل' : 'Mobile'}</dt>
                <dd dir="ltr">{state.profile.phone}</dd>
              </div>
              <div>
                <dt>{ar ? 'نوع الحساب' : 'Account type'}</dt>
                <dd>{ar ? ROLE[state.profile.role]?.[0] ?? state.profile.role : ROLE[state.profile.role]?.[1] ?? state.profile.role}</dd>
              </div>
              <div>
                <dt>{ar ? 'حالة التوثيق' : 'Verification'}</dt>
                <dd>
                  {state.profile.emailVerified && (state.profile.role === 'STUDENT' || state.profile.phoneVerified)
                    ? state.profile.role === 'STUDENT'
                      ? ar
                        ? 'البريد مؤكد'
                        : 'Email confirmed'
                      : ar
                        ? 'البريد والموبايل مؤكدين'
                        : 'Email and mobile confirmed'
                    : ar
                      ? 'فيه بيانات لسه مش مؤكدة'
                      : 'Something is not confirmed yet'}
                </dd>
              </div>
            </dl>
            <p className="settings__note">
              {ar
                ? 'تغيير البريد أو الموبايل محتاج تأكيد من جديد، عشان كده بيتعمل من صفحة التوثيق.'
                : 'Changing your email or mobile needs a fresh confirmation, so it runs from the verification page.'}
            </p>
            <div className="cluster">
              <Button variant="secondary" to="/verify">{ar ? 'صفحة التوثيق' : 'Verification'}</Button>
              <Button variant="ghost" to="/forgot-password">{ar ? 'تغيير كلمة السر' : 'Change password'}</Button>
            </div>
          </section>

          <form className="settings__block" onSubmit={save} aria-labelledby="settings-form">
            <h2 id="settings-form">{ar ? 'تعديل بسيط' : 'Quick edit'}</h2>
            <Input name="fullName" label={ar ? 'الاسم' : 'Name'} defaultValue={state.profile.fullName} minLength={3} maxLength={80} required />
            <Select name="preferredLocale" label={ar ? 'لغة الواجهة' : 'Interface language'} defaultValue={state.profile.preferredLocale} onChange={(event) => setLocale(event.target.value === 'EN' ? 'en' : 'ar')}>
              <option value="AR">العربية</option>
              <option value="EN">English</option>
            </Select>
            {saved && <p className="settings__saved" role="status">{ar ? 'اتحفظ.' : 'Saved.'}</p>}
            {failure && <p className="settings__failed" role="alert">{failure}</p>}
            <Button type="submit" loading={busy}>{ar ? 'احفظ' : 'Save'}</Button>
          </form>
        </>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  return (
    <PublicShell>
      <header className="page-head">
        <div className="container">
          <span className="eyebrow">{ar ? 'حسابك' : 'Your account'}</span>
          <h1 className="page-head__title" data-reveal>
            {ar ? 'الإعدادات' : 'Settings'}
          </h1>
          <p className="page-head__subtitle">
            {ar ? 'بياناتك، لغتك، وحالة توثيقك.' : 'Your details, your language and your verification.'}
          </p>
        </div>
      </header>
      <Settings />
    </PublicShell>
  );
}
