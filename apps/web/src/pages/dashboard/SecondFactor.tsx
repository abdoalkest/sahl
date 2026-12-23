import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { catalogRequest } from '../../lib/api';
import { setMfaAsker } from '../../lib/mfaPrompt';
import { Button, Input } from '../../components/ui/primitives';
import { OpsSection } from '../../components/layout/OpsShell';

/**
 * The desk's second factor, on the account page: the QR for the authenticator,
 * the same seed in text for a phone that will not scan, one code to prove the
 * two are talking, and the ten recovery codes shown exactly once.
 */

type MfaState = { enrolled: boolean; enabledAt: string | null };

export function SecondFactorCard() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const user = authState.status === 'signedIn' ? authState.me.user : null;

  const [state, setState] = useState<MfaState | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    catalogRequest<MfaState>('/auth/mfa')
      .then(setState)
      .catch(() => setState({ enrolled: false, enabledAt: null }));
  }, [user?.role]);

  if (user?.role !== 'ADMIN') return null;

  async function start() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const answer = await catalogRequest<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup', { method: 'POST' });
      setSecret(answer.secret);
      setQr(await QRCode.toDataURL(answer.otpauthUrl, { margin: 1, width: 220 }));
      setState({ enrolled: true, enabledAt: null });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : L('ما تمّش.', 'That did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const answer = await catalogRequest<{ recoveryCodes: string[] }>('/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      setRecovery(answer.recoveryCodes);
      setSecret(null);
      setQr(null);
      setCode('');
      setState({ enrolled: true, enabledAt: new Date().toISOString() });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : L('الكود ما اتحققش.', 'That code was not accepted.'));
    } finally {
      setBusy(false);
    }
  }

  /* The phone is gone and nobody else is in the desk: a code to the mailbox and
     a day's wait, announced to everybody the moment it is asked for. */
  async function lostPhone() {
    setBusy(true);
    setError(null);
    setNotice(null);
    setAsking(true);
    try {
      const answer = await catalogRequest<{ availableAt: string }>('/auth/mfa/recovery/request', { method: 'POST' });
      const when = new Date(answer.availableAt).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      setNotice(
        L(
          `بعتنالك كود على إيميلك، وهيشتغل بعد ٢٤ ساعة (${when}). الإدارة اتبلّغت بالطلب دلوقتي.`,
          `A code is on its way to your mailbox and it works after twenty-four hours (${when}). The administration has been told now.`,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : L('الطلب ما تمّش.', 'The request did not go through.'));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await catalogRequest('/auth/mfa/disable', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      setState({ enrolled: false, enabledAt: null });
      setCode('');
      setRecovery(null);
      setNotice(L('التحقق بخطوتين اتوقف.', 'The second factor is off.'));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : L('ما تمّش.', 'That did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  const enabled = Boolean(state?.enabledAt);

  return (
    <OpsSection
      title={L('التحقق بخطوتين', 'Two-step sign-in')}
      note={
        enabled
          ? L('مفعّل. أي عملية حساسة في المكتب بتطلب كود من تطبيق المصادقة.', 'On. Every sensitive desk action asks for a code from your authenticator.')
          : L('مطلوب لحساب الإدارة: كود من تطبيق مصادقة قبل تغيير دور، إنشاء أدمن، تعطيل حساب، أو قرار توثيق.', 'Required for the desk: a code from an authenticator before a role change, a new admin, a suspension or a verification decision.')
      }
    >

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-note">{notice}</p>}

      {!state && <p className="muted">{L('بنقرا حالة الحساب…', 'Reading the account…')}</p>}

      {state && !enabled && !secret && (
        <Button onClick={start} disabled={busy}>
          {busy ? L('لحظة…', 'One moment…') : L('شغّل التحقق بخطوتين', 'Turn on two-step sign-in')}
        </Button>
      )}

      {secret && (
        <div className="mfa-setup">
          {qr && <img src={qr} alt={L('كود QR لإضافته في تطبيق المصادقة', 'QR code to add in your authenticator app')} width={220} height={220} />}
          <div>
            <p>
              {locale === 'ar' ? (
                <>صوّر الكود من تطبيق المصادقة اللي على تليفونك، أو اكتب السر ده بنفسك:</>
              ) : (
                'Scan it with an authenticator app such as Google Authenticator or any TOTP app, or type this seed by hand:'
              )}
            </p>
            <code className="mfa-secret" dir="ltr">{secret}</code>
            <label className="ops__field">
              <span>{L('اكتب الكود اللي ظهر في التطبيق', 'Type the code the app shows')}</span>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                placeholder="123456"
              />
            </label>
            <Button onClick={confirm} disabled={busy || code.length !== 6}>
              {busy ? L('لحظة…', 'One moment…') : L('أكّد وفعّل', 'Confirm and turn on')}
            </Button>
          </div>
        </div>
      )}

      {recovery && (
        <div className="mfa-recovery">
          <h3>{L('أكواد الاسترجاع', 'Recovery codes')}</h3>
          <p>{L('عشر أكواد، كل واحد بيشتغل مرة واحدة. احفظهم في مكان آمن دلوقتي، مش هيظهروا تاني.', 'Ten codes, each works once. Keep them somewhere safe now; they will not be shown again.')}</p>
          <ol className="mfa-recovery-list" dir="ltr">
            {recovery.map((value) => <li key={value}><code>{value}</code></li>)}
          </ol>
          <Button
            variant="secondary"
            onClick={() => {
              const blob = new Blob([recovery.join('\n')], { type: 'text/plain' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'sahl-recovery-codes.txt';
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            {L('نزّلهم كملف', 'Download them')}
          </Button>
        </div>
      )}

      {enabled && (
        <div className="mfa-off">
          <label className="ops__field">
            <span>{L('كود من التطبيق أو كود استرجاع لتعطيله', 'A code from the app, or a recovery code, to turn it off')}</span>
            <Input value={code} onChange={(event) => setCode(event.target.value.trim())} dir="ltr" autoComplete="one-time-code" />
          </label>
          <div className="mfa-off-actions">
            <Button variant="danger" onClick={turnOff} disabled={busy || code.length < 6}>
              {L('عطّل التحقق بخطوتين', 'Turn off two-step sign-in')}
            </Button>
            <Button variant="ghost" onClick={lostPhone} disabled={busy || asking}>
              {L('ضيّعت التليفون؟', 'Lost your phone?')}
            </Button>
          </div>
        </div>
      )}
    </OpsSection>
  );
}

/**
 * The six digits, asked for at the moment a sensitive action needs them, then
 * handed back to the request that was refused. Mounted once for the desk.
 */
export function MfaPromptHost() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [pending, setPending] = useState<{ resolve: (value: string | null) => void } | null>(null);
  const [code, setCode] = useState('');

  const ask = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        setCode('');
        setPending({ resolve });
      }),
    [],
  );

  useEffect(() => {
    if (authState.status === 'signedIn' && authState.me.user.role === 'ADMIN') {
      setMfaAsker(ask);
      return () => setMfaAsker(null);
    }
    setMfaAsker(null);
    return undefined;
  }, [authState, ask]);

  if (!pending) return null;

  const close = (value: string | null) => {
    pending.resolve(value);
    setPending(null);
  };

  return (
    <div className="mfa-prompt-backdrop" role="dialog" aria-modal="true" aria-labelledby="mfa-prompt-title">
      <div className="mfa-prompt">
        <h2 id="mfa-prompt-title">{L('الكود من تطبيق المصادقة', 'The code from your authenticator')}</h2>
        <p>{L('العملية دي بتغيّر حساب حد أو قرار توثيق، فمحتاجة الكود.', 'This action changes somebody\'s account or a verification decision, so it needs the code.')}</p>
        <Input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          placeholder="123456"
          autoFocus
        />
        <div className="mfa-prompt-actions">
          <Button onClick={() => close(code)} disabled={code.length !== 6}>{L('تأكيد', 'Confirm')}</Button>
          <Button variant="ghost" onClick={() => close(null)}>{L('إلغاء', 'Cancel')}</Button>
        </div>
      </div>
    </div>
  );
}
