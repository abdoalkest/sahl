import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { countLabel } from '../../lib/plural';
import { statusText } from '../../lib/statusText';
import { StudentBar } from '../../components/layout/StudentBar';

/**
 * One list, four ledgers: bookings, orders, discount codes and the places a
 * student goes back to. Every figure on the dashboard is a door into the rows
 * behind it, and the rows carry what a person needs next: the details, a
 * complaint with the reference already in it, a cancel while it still can be,
 * and a way to put a finished one out of sight without deleting it.
 */

type Row = {
  id: string;
  reference?: string;
  kind?: string;
  code?: string;
  title: string;
  place: string;
  placeArea?: string;
  to: string;
  date: string;
  amount?: string | null;
  saved?: string | null;
  currency: string;
  status: string;
  items?: number;
  meta?: string;
  canCancel: boolean;
  canHide: boolean;
  hidden: boolean;
};

type Ledger = { counts: Record<string, number>; total: number; rows: Row[] };
type Places = { total: number; places: Array<{ label: string; count: number; to: string; kind: string }> };

const KIND = {
  requests: { path: '/me/requests', ar: 'طلباتي', en: 'My requests', arOne: 'طلب', enOne: 'request' },
  bookings: { path: '/me/bookings', ar: 'حجوزاتي', en: 'My bookings', arOne: 'حجز', enOne: 'booking' },
  orders: { path: '/me/orders', ar: 'أوردراتي', en: 'My orders', arOne: 'أوردر', enOne: 'order' },
  discounts: { path: '/me/discounts', ar: 'أكواد الخصم', en: 'Discount codes', arOne: 'كود', enOne: 'code' },
  places: { path: '/me/places', ar: 'أكتر مكان بتروحه', en: 'Where you go most', arOne: 'مكان', enOne: 'place' },
} as const;

type Kind = keyof typeof KIND;

/* Every status the API can send, in both languages: an unknown one used to
   print its raw enum in the middle of an Arabic sentence. */
const WORDS: Record<string, [string, string]> = {
  REQUESTED: ['مستني موافقة السواق', 'Waiting for the driver'],
  ACCEPTED: ['متأكد', 'Confirmed'],
  REJECTED: ['مرفوض', 'Declined'],
  CANCELLED_BY_STUDENT: ['ملغي', 'Cancelled'],
  CANCELLED_BY_DRIVER: ['السواق لغى', 'Cancelled by the driver'],
  COMPLETED: ['مكتمل', 'Done'],
  NO_SHOW: ['محدش حضرش', 'No-show'],
  NEW: ['وصل للمطعم', 'Sent'],
  PREPARING: ['بيتجهز', 'Preparing'],
  READY: ['جاهز', 'Ready'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  CANCELLED: ['ملغي', 'Cancelled'],
  SUBMITTED: ['مستني رد صاحب المكان', 'Waiting for the owner'],
  VIEWED: ['صاحب المكان شافه', 'Seen by the owner'],
  DECLINED: ['مرفوض', 'Declined'],
  WITHDRAWN: ['سحبته', 'Withdrawn'],
  ISSUED: ['متاح', 'Ready'],
  USED: ['اتستخدم', 'Used'],
  EXPIRED: ['انتهى', 'Expired'],
};

const L = (locale: 'ar' | 'en', ar: string, en: string) => (locale === 'ar' ? ar : en);

export function StudentLedgerPage({ kind }: { kind: Kind }) {
  const { locale } = useLocale();
  const [params] = useSearchParams();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [places, setPlaces] = useState<Places | null>(null);
  const [status, setStatus] = useState<string>(params.get('status') ?? '');
  const [term, setTerm] = useState('');
  const [sort, setSort] = useState<'new' | 'old'>('new');
  const [hidden, setHidden] = useState<'0' | '1'>('0');
  const [error, setError] = useState('');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [cancelFor, setCancelFor] = useState<Row | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const meta = KIND[kind];

  const load = useMemo(
    () => async () => {
      setError('');
      try {
        if (kind === 'places') {
          try {
            setPlaces(await catalogRequest<Places>('/me/places'));
          } catch {
            setPlaces({ total: 0, places: [] });
            setError(L(locale, 'مش قادرين نقرا الأماكن دلوقتي.', 'Could not read your places just now.'));
          }
          return;
        }
        const search = new URLSearchParams();
        if (status) search.set('status', status);
        if (term.trim().length >= 2) search.set('q', term.trim());
        if (sort === 'old') search.set('sort', 'old');
        if (hidden === '1') search.set('hidden', '1');
        setLedger(await catalogRequest<Ledger>(`${meta.path}?${search.toString()}`));
      } catch {
        setError(L(locale, 'مش قادرين نقرا الليستة دلوقتي.', 'Could not read this list just now.'));
      }
    },
    [kind, status, term, sort, hidden, locale, meta.path],
  );

  useEffect(() => {
    void load();
  }, [load]);

  /* The owner said yes; the student says yes back, and the place is held. */
  const confirmBooking = async (row: Row) => {
    setBusy(true);
    setNote('');
    try {
      await catalogRequest(`/me/housing-requests/${row.id}/confirm`, { method: 'POST' });
      setNote(L(locale, `تم التأكيد على ${row.title}.`, `Confirmed ${row.title}.`));
      await load();
    } catch {
      setNote(L(locale, 'مش عارف أأكد دلوقتي — جرّب تاني.', 'Could not confirm just now. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const act = async (row: Row, action: 'cancel' | 'hide') => {
    setBusy(true);
    setNote('');
    try {
      if (action === 'cancel') {
        const ledgerOf = row.kind === 'HOUSING' || row.kind === 'RIDE' || kind === 'bookings' ? 'bookings' : 'orders';
        await catalogRequest(`/me/${ledgerOf}/${row.id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: cancelReason.trim() || undefined }),
        });
        setNote(L(locale, `الطلب ${row.reference ?? ''} اتلغى.`, `Cancelled ${row.reference ?? ''}.`));
        setCancelFor(null);
        setCancelReason('');
      } else {
        const ledgerOf = row.kind === 'HOUSING' || row.kind === 'RIDE' || kind === 'bookings' ? 'bookings' : 'orders';
        await catalogRequest(`/me/${ledgerOf}/${row.id}/hide`, { method: 'POST' });
        setNote(L(locale, 'اتشال من قائمتك، والسجل باقي عند الإدارة.', 'Hidden from your list. The record stays with the desk.'));
      }
      await load();
    } catch {
      setNote(L(locale, 'مش عارف أنفّذ ده دلوقتي — جرّب تاني.', 'Could not do that just now. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const rows = kind === 'places' ? [] : ledger?.rows ?? [];
  const counts = ledger?.counts ?? {};
  /* A chip that filters to nothing is not a door: only the statuses that have
     rows behind them are drawn (owner, 23 Dec 2026). */
  const statusKeys = Object.keys(counts)
    .filter((key) => (counts[key] ?? 0) > 0)
    .sort((a, b) => counts[b]! - counts[a]!);

  return (
    <div className="day">
      <StudentBar />
      <main className="day__body">
        <p className="ledger__crumb">
          <Link to="/dashboard/student">{L(locale, 'يومي', 'My day')}</Link>
          <span aria-hidden="true"> › </span>
          {L(locale, meta.ar, meta.en)}
        </p>
        <h1 className="ledger__title">{L(locale, meta.ar, meta.en)}</h1>

        {kind !== 'places' && (
          <>
            <div className="ledger__tools">
              <label className="ledger__search">
                <span className="sr-only">{L(locale, 'دوّر في القائمة', 'Search this list')}</span>
                <input
                  type="search"
                  value={term}
                  onChange={(event) => setTerm(event.target.value)}
                  placeholder={L(locale, 'دوّر بالمكان أو الرقم', 'Search by place or reference')}
                />
              </label>
              <button type="button" className="ledger__sort" onClick={() => setSort(sort === 'new' ? 'old' : 'new')}>
                {sort === 'new' ? L(locale, 'الأحدث الأول', 'Newest first') : L(locale, 'الأقدم الأول', 'Oldest first')}
              </button>
              <button type="button" className="ledger__sort" onClick={() => setHidden(hidden === '1' ? '0' : '1')} aria-pressed={hidden === '1'}>
                {hidden === '1' ? L(locale, 'اللي شلته', 'Hidden') : L(locale, 'المخفي', 'Hidden')}
              </button>
            </div>

            <div className="ledger__chips" role="group" aria-label={L(locale, 'فلترة بالحالة', 'Filter by status')}>
              <button type="button" className={`ledger__chip${status === '' ? ' is-on' : ''}`} onClick={() => setStatus('')}>
                {L(locale, 'الكل', 'All')} <b>{formatNumber(ledger?.total ?? 0, locale)}</b>
              </button>
              {statusKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`ledger__chip${status === key ? ' is-on' : ''}`}
                  onClick={() => setStatus(status === key ? '' : key)}
                >
                  {statusText(WORDS, key, locale)} <b>{formatNumber(counts[key] ?? 0, locale)}</b>
                </button>
              ))}
            </div>
          </>
        )}

        {note && <p className="ledger__note" role="status">{note}</p>}
        {error && <p className="ledger__note ledger__note--error">{error}</p>}

        {kind === 'places' && (
          places === null ? (
            <p className="ledger__empty">{L(locale, 'بنقرا الأماكن…', 'Reading your places…')}</p>
          ) : places.places.length === 0 ? (
            <div className="ledger__empty">
              <p>{L(locale, 'لسه محجزتش ولا طلبت حاجة.', 'You have not booked or ordered anything yet.')}</p>
              <Link className="ledger__cta" to="/offers">{L(locale, 'شوف العروض', 'See the offers')}</Link>
            </div>
          ) : (
            <ul className="ledger__places">
              {places.places.map((place, index) => (
                <li key={place.label}>
                  <span className="ledger__rank">{formatNumber(index + 1, locale)}</span>
                  <Link to={place.to}>{place.label}</Link>
                  <b>
                    {formatNumber(place.count, locale)}{' '}
                    {countLabel(place.count, { ar: { one: 'مرة', two: 'مرة', few: 'مرات', many: 'مرة' }, en: { one: 'time', many: 'times' } }, locale)}
                  </b>
                </li>
              ))}
            </ul>
          )
        )}

        {kind !== 'places' && ledger !== null && rows.length === 0 && (
          <div className="ledger__empty">
            <p>
              {status
                ? L(locale, 'مفيش حاجة بالحالة دي.', 'Nothing with this status.')
                : kind === 'requests'
                  ? L(locale, 'لسه مطلبتش حاجة من أي خدمة.', 'You have not asked for anything yet.')
                  : kind === 'bookings'
                  ? L(locale, 'لسه محجزتش حاجة.', 'You have not booked anything yet.')
                  : kind === 'orders'
                    ? L(locale, 'لسه طلبت حاجة.', 'You have not ordered anything yet.')
                    : L(locale, 'لسه مستخدمتش كود.', 'You have not used a code yet.')}
            </p>
            <Link className="ledger__cta" to={kind === 'requests' || kind === 'bookings' ? '/transport' : kind === 'orders' ? '/offers' : '/cafes'}>
              {L(locale, 'شوف المتاح', 'See what is available')}
            </Link>
          </div>
        )}

        {kind !== 'places' && rows.length > 0 && (
          <ul className="ledger__list">
            {rows.map((row) => (
              <li key={row.id} className="ledger__row">
                <div className="ledger__main">
                  <p className="ledger__rowtitle">{row.title}</p>
                  <p className="ledger__rowmeta">
                    {row.place} · {formatDay(row.date, locale)}
                    {row.amount ? ` · ${formatMoney(row.amount, locale)}` : ''}
                    {row.saved ? ` · ${L(locale, 'وفّرت', 'saved')} ${formatMoney(row.saved, locale)}` : ''}
                  </p>
                  <p className="ledger__rowstatus" data-status={row.status}>
                    {kind === 'requests' && (
                      <span className="ledger__rowkind">
                        {row.kind === 'HOUSING'
                          ? L(locale, 'سكن', 'Housing')
                          : row.kind === 'ORDER'
                            ? L(locale, 'أوردر', 'Order')
                            : L(locale, 'رحلة', 'Ride')}
                      </span>
                    )}
                    {statusText(WORDS, row.status, locale)}
                  </p>
                </div>
                {/* The cancel was only inside the ⋮ menu, so a student reading
                    the row saw no way out of a booking he no longer wants
                    (review, 23 Dec 2026). */}
                {row.canCancel && (
                  <button
                    type="button"
                    className="ledger__quickcancel"
                    onClick={() => setCancelFor(row)}
                  >
                    {L(locale, 'إلغاء', 'Cancel')}
                  </button>
                )}
                <button
                  type="button"
                  className="ledger__more"
                  aria-label={L(locale, 'تصرفات', 'Actions')}
                  aria-expanded={openMenu === row.id}
                  onClick={() => setOpenMenu(openMenu === row.id ? null : row.id)}
                >
                  ⋮
                </button>
                {openMenu === row.id && (
                  <div className="ledger__menu">
                    <Link
                      to={kind === 'orders' || row.kind === 'ORDER' ? `/dashboard/student/orders/${row.id}` : row.to}
                      onClick={() => setOpenMenu(null)}
                    >
                      {L(locale, 'عرض التفاصيل', 'View details')}
                    </Link>
                    <Link
                      to={`/complaints?category=${kind === 'bookings' ? (row.kind === 'HOUSING' ? 'HOUSING' : 'RIDE') : 'ORDER'}&target=${row.id}&ref=${encodeURIComponent(row.reference ?? '')}&place=${encodeURIComponent(row.title)}`}
                      onClick={() => setOpenMenu(null)}
                    >
                      {L(locale, 'تقديم شكوى', 'Complain')}
                    </Link>
                    {row.kind === 'HOUSING' && row.status === 'ACCEPTED' && (
                      <button type="button" disabled={busy} onClick={() => { setOpenMenu(null); void confirmBooking(row); }}>
                        {L(locale, 'أكّد الحجز', 'Confirm the booking')}
                      </button>
                    )}
                    {row.canCancel && (
                      <button type="button" onClick={() => { setOpenMenu(null); setCancelFor(row); }}>
                        {L(locale, 'إلغاء', 'Cancel')}
                      </button>
                    )}
                    {row.canHide && (
                      <button type="button" disabled={busy} onClick={() => { setOpenMenu(null); void act(row, 'hide'); }}>
                        {L(locale, 'إخفاء من قائمتي', 'Hide from my list')}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>

      {cancelFor && (
        <div className="ledger__dialogwrap">
          <button type="button" className="ledger__scrim" aria-label={L(locale, 'إغلاق', 'Close')} onClick={() => setCancelFor(null)} />
          <div className="ledger__dialog" role="dialog" aria-modal="true" aria-label={L(locale, 'تأكيد الإلغاء', 'Confirm the cancellation')}>
            <h2>{L(locale, 'متأكد إنك عايز تلغي؟', 'Cancel this one?')}</h2>
            <p className="ledger__rowmeta">{cancelFor.title} · {cancelFor.reference}</p>
            <label className="ledger__field">
              <span>{L(locale, 'السبب (اختياري)', 'Reason (optional)')}</span>
              <textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} rows={3} />
            </label>
            <div className="ledger__dialogactions">
              <button type="button" className="ledger__ghost" onClick={() => setCancelFor(null)}>{L(locale, 'رجوع', 'Back')}</button>
              <button type="button" className="ledger__danger" disabled={busy} onClick={() => void act(cancelFor, 'cancel')}>
                {L(locale, 'ألغيه', 'Cancel it')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
