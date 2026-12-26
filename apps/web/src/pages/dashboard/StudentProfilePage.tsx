import { placeLabel } from '../../lib/places';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, type Activity, type MyProfile, type StudentOptionRow } from '../../lib/api';
import { formatDay, formatMoney, isolate } from '../../lib/format';
import { LanguageToggle, Logo } from '../../components/layout/Shell';
import { SessionsPanel } from './AccountSections';

/**
 * The student's own page, short.
 *
 * It used to be one long scroll of everything the account had ever touched. The
 * owner asked for a profile you can read in one screen: who you are, whether you
 * are verified, and the three lists you actually come back for — each showing
 * its newest few and a way into the rest (owner, 22 Dec 2026).
 */

type Favorite = { id: string; title: string | null; subtitle: string | null; price: string | null; targetType: string };

/* The desk's status words are for the desk; a student reads a sentence. */
const REQUEST_STATUS: Record<string, [string, string]> = {
  SUBMITTED: ['مستني الرد', 'Waiting'],
  APPROVED: ['اتقبل', 'Approved'],
  REJECTED: ['اترفض', 'Declined'],
};

export function StudentProfilePage() {
  const { locale } = useLocale();
  const { state, signOut } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const user = state.status === 'signedIn' ? state.me.user : null;
  const [activity, setActivity] = useState<Activity | null>(null);
  const [favorites, setFavorites] = useState<Favorite[] | null>(null);
  const [requests, setRequests] = useState<StudentOptionRow[] | null>(null);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ fullName: '', university: '', faculty: '', academicYear: '', city: '', gender: '' });
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /* One section at a time, chosen from the list beside it: the page used to be
     five cards stacked, and on a phone the reader scrolled past three of them to
     reach the one they came for (owner, 23 Dec 2026). */
  const [tab, setTab] = useState<'profile' | 'address' | 'orders' | 'bookings' | 'favorites' | 'security'>('profile');

  /* Cancelling is the student's own call only until the other side answers:
     the server refuses after that, and the message says who to ask. */
  async function cancelRide(id: string) {
    setBusyId(id);
    setNote(null);
    try {
      await api.cancelRide(id);
      setActivity(await api.activity());
    } catch (error) {
      setNote(error instanceof Error ? error.message : L('الإلغاء ما تمّش.', 'The cancellation did not go through.'));
    } finally {
      setBusyId(null);
    }
  }

  async function cancelOrder(id: string) {
    setBusyId(id);
    setNote(null);
    try {
      await api.cancelOrder(id);
      setActivity(await api.activity());
    } catch (error) {
      setNote(error instanceof Error ? error.message : L('الإلغاء ما تمّش.', 'The cancellation did not go through.'));
    } finally {
      setBusyId(null);
    }
  }

  useEffect(() => {
    void api.activity().then(setActivity).catch(() => setActivity({ bookings: [], requests: [], orders: [] }));
    void api.favorites().then((result) => setFavorites(result.favorites)).catch(() => setFavorites([]));
    void api.myOptions().then((result) => setRequests(result.requests)).catch(() => setRequests([]));
    void api
      .profile()
      .then((result) => {
        setProfile(result.profile);
        setDraft({
          fullName: result.profile.fullName,
          university: result.profile.university ?? '',
          faculty: result.profile.faculty ?? '',
          academicYear: result.profile.academicYear ?? '',
          city: result.profile.city ?? '',
          gender: result.profile.gender ?? '',
        });
      })
      .catch(() => setProfile(null));
  }, []);

  /* Opening the form seeds it from what the page is already showing: an empty
     name field beside the name in the header is the same fact twice, and one of
     them is wrong (owner, 25 Dec 2026). */
  function startEdit() {
    if (profile) {
      setDraft({
        fullName: profile.fullName ?? '',
        university: profile.university ?? '',
        faculty: profile.faculty ?? '',
        academicYear: profile.academicYear ?? '',
        city: profile.city ?? '',
        gender: profile.gender ?? '',
      });
    }
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    try {
      await api.updateProfile({
        fullName: draft.fullName.trim(),
        university: draft.university.trim(),
        faculty: draft.faculty.trim(),
        academicYear: draft.academicYear.trim(),
        city: draft.city.trim(),
        ...(draft.gender === 'MALE' || draft.gender === 'FEMALE' ? { gender: draft.gender } : {}),
      });
      const refreshed = await api.profile();
      setProfile(refreshed.profile);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const initial = (profile?.fullName ?? user?.fullName ?? '?').trim().charAt(0);

  const bookings = activity?.bookings ?? [];
  const orders = activity?.orders ?? [];

  return (
    <div className="profile">
      <header className="profile__bar">
        <button type="button" className="profile__menu" aria-label={L('القائمة', 'Menu')} onClick={() => setMenuOpen(true)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
        <Logo size="sm" />
        <nav className="profile__nav" aria-label={L('أقسام الموقع', 'Sections')}>
          <Link to="/">{L('الرئيسية', 'Home')}</Link>
          <Link to="/housing">{L('السكن', 'Housing')}</Link>
          <Link to="/offers">{L('العروض', 'Offers')}</Link>
          <Link to="/transport">{L('المواصلات', 'Rides')}</Link>
        </nav>
        <div className="profile__bar-end">
          <Link to="/dashboard/student" className="profile__icon" aria-label={L('يومي', 'My day')}>
            <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
              <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4.2v4.6l3 1.8" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            </svg>
          </Link>
          <LanguageToggle compact />
          <button type="button" className="profile__signout" onClick={() => void signOut()}>
            {L('خروج', 'Sign out')}
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="profile__drawer" role="dialog" aria-label={L('القائمة', 'Menu')}>
          <button type="button" className="profile__scrim" aria-label={L('إغلاق', 'Close')} onClick={() => setMenuOpen(false)} />
          <div className="profile__panel">
            <nav className="profile__panelnav">
              <Link to="/" onClick={() => setMenuOpen(false)}>{L('الرئيسية', 'Home')}</Link>
              <Link to="/housing" onClick={() => setMenuOpen(false)}>{L('السكن', 'Housing')}</Link>
              <Link to="/cafes" onClick={() => setMenuOpen(false)}>{L('الكافيهات', 'Cafes')}</Link>
              <Link to="/offers" onClick={() => setMenuOpen(false)}>{L('العروض', 'Offers')}</Link>
              <Link to="/transport" onClick={() => setMenuOpen(false)}>{L('المواصلات', 'Rides')}</Link>
              <Link to="/study-spots" onClick={() => setMenuOpen(false)}>{L('أماكن المذاكرة', 'Study spots')}</Link>
              <Link to="/dashboard/student" onClick={() => setMenuOpen(false)}>{L('يومي', 'My day')}</Link>
            </nav>
          </div>
        </div>
      )}

      <main className="profile__body">
        <div className="profile__split">
          {/* The sections, in the reading direction: right in Arabic. */}
          <nav className="profile__tabs" aria-label={L('أقسام حسابي', 'My account sections')}>
            {([
              ['profile', L('بياناتي', 'My details'), null],
              ['address', L('العنوان', 'Address'), null],
              ['orders', L('الطلبات', 'Orders'), orders.length],
              ['bookings', L('الحجوزات', 'Bookings'), bookings.length],
              ['favorites', L('المفضلة', 'Saved'), favorites?.length ?? null],
              ['security', L('الأمان', 'Security'), null],
            ] as const).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className={`profile__tab ${tab === key ? 'is-active' : ''}`}
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => setTab(key)}
              >
                <span>{label}</span>
                {typeof count === 'number' && count > 0 && <span className="profile__tabcount">{count}</span>}
              </button>
            ))}
          </nav>

          <div className="profile__panes">
            {tab === 'profile' && (
                      <section className="profile__card profile__card--who">
                        <div className="profile__who">
                          {profile?.avatarUrl ? (
                            <img className="profile__face" src={profile.avatarUrl} alt="" />
                          ) : (
                            <span className="profile__face profile__face--letter" aria-hidden="true">{initial}</span>
                          )}
                          <div>
                            <p className="profile__eyebrow">{L('حسابي', 'My account')}</p>
                            <h1 className="profile__name">{isolate(profile?.fullName ?? user?.fullName ?? '')}</h1>
                            <p className="profile__meta">{profile?.email ?? user?.email}</p>
                            {profile?.phone && <p className="profile__meta" dir="ltr">{profile.phone}</p>}
                            {(profile?.university || profile?.faculty || profile?.academicYear) && (
                              <p className="profile__meta">
                                {[profile?.faculty, profile?.university, profile?.academicYear].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {profile?.city && <p className="profile__meta">{profile.city}</p>}
                          </div>
                        </div>
                        {profile && (() => {
                          /* What is left before the profile is complete, counted
                             rather than guessed: five things a provider or a
                             driver needs to trust, and the last one is the
                             student card (owner, 25 Dec 2026). */
                          const items = [
                            { done: Boolean(profile.fullName?.trim()), label: L('الاسم', 'Name'), to: null as string | null },
                            { done: profile.emailVerified, label: L('البريد متأكد', 'Email confirmed'), to: '/verify' },
                            { done: Boolean(profile.phone), label: L('الموبايل مسجّل', 'Mobile on file'), to: '/settings' },
                            { done: Boolean(profile.university && profile.faculty && profile.academicYear), label: L('الجامعة والكلية والسنة', 'University, faculty and year'), to: '/settings' },
                            { done: Boolean(profile.city), label: L('المدينة', 'City'), to: '/settings' },
                            { done: Boolean(profile.gender), label: L('الجنس', 'Sex'), to: null as string | null },
                          ];
                          const done = items.filter((item) => item.done).length;
                          const percent = Math.round((done / items.length) * 100);
                          const missing = items.filter((item) => !item.done);
                          return (
                            <div className="profile__complete">
                              <div className="profile__completehead">
                                <b>{percent}%</b>
                                <span>{L('البروفايل مكتمل', 'profile complete')}</span>
                              </div>
                              <div className="profile__progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={L('نسبة اكتمال البروفايل', 'Profile completeness')}>
                                <span style={{ inlineSize: `${percent}%` }} />
                              </div>
                              {missing.length > 0 ? (
                                <ul className="profile__todo">
                                  {missing.map((item) => (
                                    <li key={item.label}>
                                      {item.to ? <Link to={item.to}>{item.label}</Link> : item.label}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="profile__done">{L('كل حاجة كاملة. وثّق بالكرنية عشان تبقى ١٠٠٪ وجنب اسمك علامة صح.', 'Everything is filled in. Verify with your student card to reach 100% and get the check beside your name.')}</p>
                              )}
                              <Link className="profile__verify" to="/dashboard/verification">
                                {L('وثّق بالكرنية', 'Verify with your student card')}
                              </Link>
                            </div>
                          );
                        })()}
                        <div className="profile__chips">
                          {/* One source for the state: the profile the API just
                              returned. The page read the session for the chips
                              and the profile for the checklist, so it could say
                              «البريد متأكد» and «الإيميل مش متأكد» together
                              (owner, 25 Dec 2026). */}
                          <span className={`profile__chip ${profile?.emailVerified ? 'is-on' : ''}`}>
                            {profile?.emailVerified ? L('الإيميل متأكد', 'Email confirmed') : L('الإيميل مش متأكد', 'Email not confirmed')}
                          </span>
                          {/* The number is on file; nobody has proved it yet, and
                              no code is sent to it. Saying «متأكد» without a code
                              is a claim the platform cannot back (owner, 25 Dec
                              2026). */}
                          <span className={`profile__chip ${profile?.phone ? 'is-on' : ''}`}>
                            {profile?.phone ? L('الموبايل مسجّل', 'Mobile on file') : L('مفيش موبايل', 'No mobile')}
                          </span>
                        </div>
                        {editing ? (
                          <div className="profile__edit">
                            {([
                              ['fullName', L('الاسم', 'Name')],
                              ['university', L('الجامعة', 'University')],
                              ['faculty', L('الكلية', 'Faculty')],
                              ['academicYear', L('السنة الدراسية', 'Year')],
                              ['city', L('المدينة أو العنوان', 'City or address')],
                            ] as const).map(([field, label]) => (
                              <label key={field} className="profile__field">
                                <span>{label}</span>
                                <input
                                  value={draft[field]}
                                  onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                                  maxLength={120}
                                />
                              </label>
                            ))}
                            {/* Optional: only the national ID's own digit is
                                checked against it (owner, 25 Dec 2026). */}
                            <label className="profile__field">
                              <span>{L('الجنس (اختياري)', 'Sex (optional)')}</span>
                              <select
                                value={draft.gender}
                                onChange={(event) => setDraft({ ...draft, gender: event.target.value })}
                              >
                                <option value="">{L('مش محدد', 'Not set')}</option>
                                <option value="MALE">{L('ذكر', 'Male')}</option>
                                <option value="FEMALE">{L('أنثى', 'Female')}</option>
                              </select>
                            </label>
                            <div className="profile__editfoot">
                              <button type="button" className="sahl-btn sahl-btn--primary" disabled={saving} onClick={() => void save()}>
                                {saving ? L('بنحفظ…', 'Saving…') : L('احفظ', 'Save')}
                              </button>
                              <button type="button" className="profile__cancel" onClick={() => setEditing(false)}>
                                {L('إلغاء', 'Cancel')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="profile__links">
                            <button type="button" className="profile__editbtn" onClick={startEdit}>
                              {L('عدّل بياناتي', 'Edit my details')}
                            </button>
                            <Link to="/dashboard/verification">{L('التوثيق والمستندات', 'Verification and documents')}</Link>
                            <Link to="/dashboard/account">{L('بياناتي وخصوصيتي', 'My data and privacy')}</Link>
                          </div>
                        )}
                      </section>
            )}
            {tab === 'address' && (
              <section className="profile__card">
                <div className="profile__cardhead">
                  <p className="profile__eyebrow">{L('العنوان', 'Address')}</p>
                </div>
                <dl className="profile__dl">
                  <div>
                    <dt>{L('المدينة أو العنوان', 'City or address')}</dt>
                    <dd>{profile?.city || L('مش مسجل', 'Not recorded')}</dd>
                  </div>
                  <div>
                    <dt>{L('الجامعة', 'University')}</dt>
                    <dd>{profile?.university || L('مش مسجل', 'Not recorded')}</dd>
                  </div>
                </dl>
                <div className="profile__links">
                  <button type="button" className="profile__editbtn" onClick={() => { setTab('profile'); startEdit(); }}>
                    {L('تغيير العنوان', 'Change the address')}
                  </button>
                </div>
              </section>
            )}
            {tab === 'orders' && (
                      <section className="profile__card">
                        <div className="profile__cardhead">
                          <p className="profile__eyebrow">{L('أوردراتي', 'My orders')}</p>
                          <span className="profile__count">{orders.length}</span>
                        </div>
                        {orders.length === 0 && <p className="profile__empty">{L('مفيش أوردرات لسه.', 'No orders yet.')}</p>}
                        <ul className="profile__list">
                          {orders.slice(0, 5).map((order) => (
                            <li key={order.id}>
                              <span>{order.restaurant}</span>
                              <span className="profile__aside">{formatMoney(order.total, locale)}</span>
                              {order.status === 'NEW' && (
                                <button type="button" className="profile__cancel" disabled={busyId === order.id} onClick={() => void cancelOrder(order.id)}>
                                  {L('إلغاء', 'Cancel')}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
            )}
            {tab === 'bookings' && (
                      <section className="profile__card">
                        <div className="profile__cardhead">
                          <p className="profile__eyebrow">{L('حجوزاتي', 'My bookings')}</p>
                          <span className="profile__count">{bookings.length}</span>
                        </div>
                        {bookings.length === 0 && <p className="profile__empty">{L('مفيش حجوزات لسه.', 'No bookings yet.')}</p>}
                        <ul className="profile__list">
                          {bookings.slice(0, 5).map((booking) => (
                            <li key={booking.id}>
                              <span>{placeLabel(booking.origin, locale)} {locale === 'ar' ? '←' : '→'} {placeLabel(booking.destination, locale)}</span>
                              <span className="profile__aside">{formatDay(booking.departAt, locale)}</span>
                              {booking.status === 'REQUESTED' && (
                                <button type="button" className="profile__cancel" disabled={busyId === booking.id} onClick={() => void cancelRide(booking.id)}>
                                  {L('إلغاء', 'Cancel')}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                        {bookings.length > 5 && <Link className="profile__more" to="/dashboard/student/bookings">{L('كل الحجوزات', 'All bookings')}</Link>}
                      </section>
            )}
            {tab === 'favorites' && (
                      <section className="profile__card">
                        <div className="profile__cardhead">
                          <p className="profile__eyebrow">{L('المفضلة', 'Saved')}</p>
                          <span className="profile__count">{favorites?.length ?? 0}</span>
                        </div>
                        {favorites !== null && favorites.length === 0 && (
                          <p className="profile__empty">{L('مفيش حاجة محفوظة.', 'Nothing saved yet.')}</p>
                        )}
                        <ul className="profile__list">
                          {(favorites ?? []).slice(0, 5).map((favorite) => (
                            <li key={favorite.id}>
                              <span>{favorite.title ?? favorite.subtitle ?? favorite.targetType}</span>
                              {favorite.price && <span className="profile__aside">{formatMoney(favorite.price, locale)}</span>}
                            </li>
                          ))}
                        </ul>
                      </section>
            )}
            {tab === 'security' && (
              <>
                <section className="profile__card">
                  <div className="profile__cardhead">
                    <p className="profile__eyebrow">{L('كلمة السر', 'Password')}</p>
                  </div>
                  <p className="profile__empty">{L('تغيير كلمة السر بيقفل باقي الجلسات معاه.', 'Changing the password also ends your other sessions.')}</p>
                  <div className="profile__links">
                    <Link to="/dashboard/account">{L('تغيير كلمة السر', 'Change the password')}</Link>
                  </div>
                </section>
                <SessionsPanel />
              </>
            )}
          </div>
        </div>
        {note && <p className="profile__note">{note}</p>}
      </main>
    </div>
  );
}
