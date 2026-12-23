import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';

/**
 * One button that keeps a listing for later.
 *
 * It reads what is already saved before it draws itself, so a heart never shows
 * empty on something the student saved yesterday (owner, 23 Dec 2026).
 */
export function SaveButton({ targetType, targetId }: { targetType: string; targetId: string }) {
  const { locale } = useLocale();
  const { state } = useAuth();
  const signedIn = state.status === 'signedIn' && state.me.user.role === 'STUDENT';
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    api
      .favorites()
      .then((answer) => {
        if (!live) return;
        setSaved(answer.favorites.some((row) => row.targetId === targetId));
      })
      .catch(() => live && setSaved(false));
    return () => {
      live = false;
    };
  }, [signedIn, targetId]);

  if (!signedIn) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      if (saved) {
        await api.removeFavorite(targetType, targetId);
        setSaved(false);
      } else {
        await api.saveFavorite(targetType, targetId);
        setSaved(true);
      }
    } catch {
      // The button keeps the state it had; the page is not the place for a toast.
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={`savebtn${saved ? ' is-on' : ''}`}
      aria-pressed={Boolean(saved)}
      disabled={busy}
      onClick={() => void toggle()}
    >
      <span aria-hidden="true">{saved ? '♥' : '♡'}</span>
      {saved ? L('محفوظة', 'Saved') : L('احفظ', 'Save')}
    </button>
  );
}
