import { useState, type FormEvent } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button, Input } from '../../components/ui/primitives';
import { PasswordReveal } from '../../components/ui/PasswordReveal';
import { OpsSection } from '../../components/layout/OpsShell';

/**
 * Changing the password from the account page, for every role.
 *
 * The form goes through the one path the API already owns: the current password
 * is checked, the new one is measured against the rules, and every other
 * session of this account is ended, so a phone left signed in somewhere stops
 * working the moment the password changes (deploy review, 23 Dec 2026).
 */
export function PasswordChangeCard() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get('password') ?? '');
    const confirm = String(data.get('confirmPassword') ?? '');
    setNotice(null);
    setError(null);
    if (password !== confirm) {
      setError(L('كلمتين السر مش زي بعض.', 'The two passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      await catalogRequest('/auth/password/change', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: String(data.get('currentPassword') ?? ''), password }),
      });
      form.reset();
      setNotice(L('كلمة السر اتغيرت، وباقي الأجهزة اتقفلت.', 'Password changed, and your other devices were signed out.'));
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.code === 'VALIDATION_ERROR'
          ? L('كلمة السر الحالية غلط، أو الجديدة مش مطابقة للقواعد.', 'The current password is wrong, or the new one breaks the rules.')
          : L('تعذر تغيير كلمة السر. جرّب تاني.', 'Could not change the password. Try again.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsSection
      title={L('كلمة السر', 'Password')}
      note={L(
        '٨ حروف على الأقل، فيها حرف ورقم. لما تتغير، أي جهاز تاني داخل بحسابك بيخرج.',
        'At least 8 characters, with a letter and a number. When it changes, every other device signed in to this account is signed out.',
      )}
    >
      <form className="ops__form" onSubmit={submit} noValidate>
        <Input
          name="currentPassword"
          type={showCurrent ? 'text' : 'password'}
          label={L('كلمة السر الحالية', 'Current password')}
          autoComplete="current-password"
          required
          trailing={<PasswordReveal shown={showCurrent} onToggle={() => setShowCurrent((value) => !value)} />}
        />
        <Input
          name="password"
          type={showNew ? 'text' : 'password'}
          label={L('كلمة السر الجديدة', 'New password')}
          hint={L('٨ حروف على الأقل، فيها حرف ورقم.', 'At least 8 characters, with a letter and a number.')}
          autoComplete="new-password"
          required
          trailing={<PasswordReveal shown={showNew} onToggle={() => setShowNew((value) => !value)} />}
        />
        <Input
          name="confirmPassword"
          type={showNew ? 'text' : 'password'}
          label={L('اكتبها تاني', 'Repeat the new password')}
          autoComplete="new-password"
          required
        />
        <div className="ops__arow">
          <Button type="submit" loading={busy}>{L('غيّر كلمة السر', 'Change the password')}</Button>
        </div>
        {notice && <p className="ops__notice" role="status">{notice}</p>}
        {error && <p className="ops__error" role="alert">{error}</p>}
      </form>
    </OpsSection>
  );
}
