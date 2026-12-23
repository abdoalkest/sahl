import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { BellIcon } from '../icons';

/**
 * The bell, with the number of things waiting behind it.
 *
 * It reads once when the bar draws and again when the tab comes back, so a
 * notification that arrived while the phone was in a pocket is counted the
 * moment the page is looked at — no background job, no polling (owner, 23 Dec
 * 2026).
 */
export function NotificationBell({ className = '' }: { className?: string }) {
  const { locale } = useLocale();
  const [unread, setUnread] = useState(0);
  /* One number, drawn the same way in the dot and in the words: the dot caps at
     9+, so the label does too (owner, 23 Dec 2026). */
  const badge = unread > 9 ? '9+' : String(unread);

  useEffect(() => {
    const load = () => {
      api
        .notifications()
        .then((answer) => setUnread(answer.unread))
        .catch(() => undefined);
    };
    load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return (
    <Link
      to="/notifications"
      className={`notifbell ${className}`.trim()}
      aria-label={
        unread > 0
          ? locale === 'ar'
            ? `الإشعارات (${badge} جديد)`
            : `Notifications (${badge} new)`
          : locale === 'ar'
            ? 'الإشعارات'
            : 'Notifications'
      }
    >
      <BellIcon size={20} />
      {unread > 0 && <span className="notifbell__count" aria-hidden="true">{badge}</span>}
    </Link>
  );
}
