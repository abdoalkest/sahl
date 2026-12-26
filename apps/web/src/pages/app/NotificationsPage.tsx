import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellIcon } from '../../components/icons';
import { Button } from '../../components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/patterns';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type NotificationRow } from '../../lib/api';
import { PublicShell } from '../../components/layout/Shell';

const TYPES: Record<string, [string, string]> = {
  RIDE: ['الرحلات', 'Rides'],
  HOUSING: ['السكن', 'Housing'],
  OFFER: ['العروض', 'Offers'],
  VERIFICATION: ['التوثيق', 'Verification'],
  ACCOUNT: ['الحساب', 'Account'],
  PAYMENT: ['الدفع', 'Payment'],
  SYSTEM: ['النظام', 'System'],
  COMPLAINT: ['الشكاوى', 'Complaints'],
};

function when(iso: string, locale: string): string {
  const date = new Date(iso);
  const rtf = new Intl.RelativeTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { numeric: 'auto' });
  const minutes = Math.round((date.getTime() - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(date);
}

function Notifications() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  /* A session that is still being read is not a session that is missing: the
     page used to ask a signed-in student to sign in for the first second it was
     open, which is the wrong answer said confidently (deploy review, 23 Dec
     2026). */
  const { state: authState } = useAuth();
  const user = authState.status === 'signedIn' ? authState.me.user : null;
  const sessionPending = authState.status === 'loading';
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; rows?: NotificationRow[]; unread?: number; message?: string }>({ status: 'loading' });
  /* Twenty-nine notices arrived unsorted and unfiltered; a student looking for
     the kitchen's answer read every one of them (review, 23 Dec 2026). */
  const [only, setOnly] = useState<string>('ALL');

  useEffect(() => {
    let alive = true;
    api
      .notifications()
      .then((answer) => alive && setState({ status: 'ready', rows: answer.notifications, unread: answer.unread }))
      .catch((error: ApiRequestError) => alive && setState({ status: 'error', message: error.message }));
    return () => {
      alive = false;
    };
  }, []);

  if (sessionPending) {
    return (
      <div className="container page-body">
        <LoadingState label={ar ? 'بنقرا حسابك…' : 'Reading your account…'} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container page-body">
        <EmptyState
          icon={<BellIcon size={27} />}
          title={ar ? 'سجّل دخولك تشوف إشعاراتك' : 'Sign in to see your notifications'}
          body={ar ? 'الإشعارات بتتبعت على حسابك انت بس.' : 'Notifications belong to your account only.'}
        />
        <div className="cluster" style={{ justifyContent: 'center' }}>
          <Button to={`/login?next=${encodeURIComponent('/notifications')}`}>{ar ? 'دخول' : 'Sign in'}</Button>
        </div>
      </div>
    );
  }

  async function markAll() {
    await api.markRead({ all: true }).catch(() => null);
    setState((s) => ({ ...s, rows: s.rows?.map((row) => ({ ...row, readAt: row.readAt ?? new Date().toISOString() })), unread: 0 }));
  }

  return (
    <div className="container page-body">
      <div className="notif__head">
        <p className="notif__count">
          {state.status === 'ready'
            ? ar
              ? `${state.unread ?? 0} غير مقروء من ${state.rows?.length ?? 0}`
              : `${state.unread ?? 0} unread of ${state.rows?.length ?? 0}`
            : ''}
        </p>
        {!!state.unread && (
          <Button variant="secondary" size="sm" onClick={markAll}>
            {ar ? 'علّم الكل كمقروء' : 'Mark all read'}
          </Button>
        )}
      </div>
      {state.status === 'loading' && <LoadingState label={ar ? 'بنحمّل الإشعارات…' : 'Loading notifications…'} />}
      {state.status === 'error' && (
        <ErrorState
          title={ar ? 'الإشعارات مش راضية تفتح' : 'Notifications did not load'}
          body={state.message ?? ''}
          retryLabel={ar ? 'جرّب تاني' : 'Try again'}
          onRetry={() => window.location.reload()}
        />
      )}
      {state.status === 'ready' && !state.rows?.length && (
        <EmptyState
          icon={<BellIcon size={27} />}
          title={ar ? 'مفيش إشعارات لسه' : 'Nothing here yet'}
          body={ar ? 'أول ما يرد عليك سائق أو صاحب عقار أو مطبخ، هتلاقي الإشعار هنا.' : 'When a driver, an owner or a kitchen answers you, it lands here.'}
        />
      )}
      {!!state.rows?.length && (() => {
        const all = state.rows ?? [];
        const byType = new Map<string, number>();
        for (const row of all) byType.set(row.type, (byType.get(row.type) ?? 0) + 1);
        const shown = (only === 'ALL' ? all : all.filter((row) => row.type === only)).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
        const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
        const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
        const dayLabel = (iso: string) => {
          const day = dayOf(iso);
          if (day === today) return ar ? 'النهاردة' : 'Today';
          if (day === yesterday) return ar ? 'إمبارح' : 'Yesterday';
          return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(iso));
        };
        let lastDay = '';
        return (
        <>
        <div className="notif__filters" role="group" aria-label={ar ? 'فلتر الإشعارات' : 'Filter notifications'}>
          <button type="button" className={`notif__chip${only === 'ALL' ? ' is-on' : ''}`} aria-pressed={only === 'ALL'} onClick={() => setOnly('ALL')}>
            {ar ? 'الكل' : 'All'} {all.length}
          </button>
          {[...byType.entries()].map(([type, count]) => (
            <button
              key={type}
              type="button"
              className={`notif__chip${only === type ? ' is-on' : ''}`}
              aria-pressed={only === type}
              onClick={() => setOnly(only === type ? 'ALL' : type)}
            >
              {ar ? TYPES[type]?.[0] ?? type : TYPES[type]?.[1] ?? type} {count}
            </button>
          ))}
        </div>
        {shown.length === 0 && (
          <EmptyState icon={<BellIcon size={27} />} title={ar ? 'مفيش إشعارات من النوع ده' : 'Nothing of this kind'} body={ar ? 'جرّب «الكل».' : 'Try All.'} />
        )}
        <ul className="notif__list">
          {shown.map((row) => {
            const day = dayOf(row.createdAt);
            const heading = day !== lastDay ? dayLabel(row.createdAt) : null;
            lastDay = day;
            return (
            <li key={row.id} className="notif__item">
              {heading && <p className="notif__day">{heading}</p>}
              <span className={`notif__row${row.readAt ? '' : ' is-unread'}`}>
                <span className="notif__dot" aria-hidden="true" />
                <div className="notif__body">
                  <p className="notif__title">{ar ? row.titleAr : row.titleEn}</p>
                  <p className="notif__text">{ar ? row.bodyAr : row.bodyEn}</p>
                  <p className="notif__meta">
                    <span>{ar ? TYPES[row.type]?.[0] ?? row.type : TYPES[row.type]?.[1] ?? row.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{when(row.createdAt, locale)}</span>
                  </p>
                </div>
              </span>
            </li>
            );
          })}
        </ul>
        </>
        );
      })()}
      <p className="notif__foot">
        <Link to="/dashboard/student">{ar ? 'لوحة حسابي' : 'My dashboard'}</Link>
      </p>
    </div>
  );
}

export function NotificationsPage() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  return (
    <PublicShell>
      <header className="page-head">
        <div className="container">
          <span className="eyebrow">{ar ? 'حسابك' : 'Your account'}</span>
          <h1 className="page-head__title" data-reveal>
            {ar ? 'الإشعارات' : 'Notifications'}
          </h1>
          <p className="page-head__subtitle">
            {ar ? 'كل رد على طلباتك في مكان واحد، من غير ما تلف على الصفحات.' : 'Every answer to your requests in one place.'}
          </p>
        </div>
      </header>
      <Notifications />
    </PublicShell>
  );
}
