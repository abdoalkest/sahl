import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type PropertyDashboard } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { formatMoney, moneyParts } from '../../lib/format';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { HOUSING, PROPERTY, VERIFICATION, clock, dayLine, today, waited, word } from '../../lib/opsText';

export function PropertyDashboardPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: PropertyDashboard;
    message?: string;
  }>({ status: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .propertyDashboard()
      .then((data) => !cancelled && setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message: error instanceof ApiRequestError ? error.message : L('حصل خطأ', 'Something went wrong'),
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function decide(id: string, decision: 'ACCEPT' | 'DECLINE') {
    setBusy(id);
    setNotice(null);
    try {
      await api.decideHousingRequest(id, decision);
      const fresh = await api.propertyDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(
        decision === 'ACCEPT'
          ? L('قبلت الطلب، والطالب هيوصله الرد.', 'Request accepted. The student has the answer.')
          : L('رفضت الطلب.', 'Request declined.'),
      );
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  const data = state.data;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const fullName = data?.owner.fullName ?? account?.fullName ?? '';
  const initials = fullName.trim().charAt(0) || 'س';
  const request = data?.requests[0] ?? null;
  const verification = data?.owner.verificationStatus ?? 'NOT_SUBMITTED';

  return (
    <OpsShell
      eyebrow={L('صاحب سكن · طنطا', 'Property owner · Tanta')}
      title={fullName}
      initials={initials}
      meta={
        data ? (
          <>
            <span>{today(locale)}</span>
            <span>
              <b>{data.counts.published}</b> {L('وحدة منشورة', 'published')}
              {data.properties[0] ? ` · ${placeLabel(data.properties[0].area, locale)}${locale === 'ar' ? '، ' : ', '}${placeLabel(data.properties[0].city, locale)}` : ''}
            </span>
          </>
        ) : (
          <span>{today(locale)}</span>
        )
      }
      status={{
        text: word(VERIFICATION, verification, locale),
        tone: verification === 'VERIFIED' ? 'ok' : verification === 'NOT_SUBMITTED' ? 'warn' : 'quiet',
        to: verification === 'VERIFIED' ? undefined : '/dashboard/verification',
      }}
    >
      {state.status === 'loading' && <p className="ops__state-line">{L('بنجهز صفحتك', 'Reading your page')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}
      {notice && <p className="ops__state-line">{notice}</p>}

      {data && (
        <div className="ops__two">
          <div className="ops__side">
            {request ? (
              <section className="ops__anchor" aria-label={L('طلب سكن مستني ردك', 'A housing request waiting on you')}>
                <p className="ops__alabel">{L('طلب سكن مستني ردك', 'Waiting on your answer')}</p>
                <h2 className="ops__atitle">
                  {request.student} · {request.property}
                </h2>
                <div className="ops__atime">
                  <b>{moneyParts(request.monthlyRent, locale).amount}</b>
                  <span>
                    {moneyParts(request.monthlyRent, locale).unit} {L('في الشهر', 'a month')}
                  </span>
                </div>
                <p className="ops__aline">
                  {request.message
                    ? request.message
                    : L(
                        `${placeLabel(request.area, locale)}${locale === 'ar' ? '، ' : ', '}${placeLabel(request.city, locale)}. الطلب وصلك ${waited(request.createdAt, locale)}.`,
                        `${request.area}, ${request.city}. The request has been ${waited(request.createdAt, locale)}.`,
                      )}
                </p>
                <div className="ops__arow">
                  <button
                    type="button"
                    className="ops__act ops__act--solid"
                    disabled={busy === request.id}
                    onClick={() => void decide(request.id, 'ACCEPT')}
                  >
                    {L('اقبل الطلب', 'Accept')}
                  </button>
                  <button
                    type="button"
                    className="ops__act"
                    disabled={busy === request.id}
                    onClick={() => void decide(request.id, 'DECLINE')}
                  >
                    {L('ارفض', 'Decline')}
                  </button>
                </div>
              </section>
            ) : (
              <OpsEmpty
                title={L('مفيش طلبات سكن مستنية', 'No housing requests waiting')}
                note={L(
                  'لما طالب يبعت طلب على وحدة منشورة، هيظهر هنا بالرسالة والإيجار.',
                  'When a student asks about a published unit, the request lands here with its message and rent.',
                )}
              />
            )}

            <div className="ops__figures">
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.waiting}
                  <small>{L('طلب', 'req.')}</small>
                </p>
                <p className="ops__figlabel">{L('مستني ردك', 'waiting on you')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.published}
                  <small>{L('وحدة', 'units')}</small>
                </p>
                <p className="ops__figlabel">{L('منشورة للطلبة', 'published to students')}</p>
              </div>
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {moneyParts(data.counts.monthlyValue, locale).amount}
                  <small>{moneyParts(data.counts.monthlyValue, locale).unit}</small>
                </p>
                <p className="ops__figlabel">{L('إيجار شهري على الوحدات المنشورة', 'monthly rent published')}</p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <OpsSection
              title={L('طلبات السكن', 'Housing requests')}
              note={L('الأحدث الأول', 'newest first')}
            >
              {data.requests.length === 0 ? (
                <OpsEmpty title={L('مفيش طلبات', 'No requests')} />
              ) : (
                <div className="ops__list">
                  {data.requests.map((row) => (
                    <article className="ops__row" key={row.id}>
                      <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
                      <div>
                        <p className="ops__rowtitle">
                          {row.student} · {row.property}
                        </p>
                        <p className="ops__rowmeta">
                          {placeLabel(row.area, locale)}، {placeLabel(row.city, locale)} · {formatMoney(row.monthlyRent, locale)}
                          {row.moveIn
                            ? ` · ${L('السكن من', 'move in')} ${dayLine(row.moveIn, locale)}`
                            : ''}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--warn">{word(HOUSING, row.status, locale)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('وحداتك', 'Your units')}
              note={data.properties.length ? L(`${data.properties.length} وحدة`, `${data.properties.length} units`) : undefined}
            >
              {data.properties.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش وحدات لسه', 'No units yet')}
                  note={L('ضيف وحدة، وبعد الموافقة عليها تظهر للطلبة.', 'Add a unit and it goes live to students once approved.')}
                />
              ) : (
                <div className="ops__list">
                  {data.properties.map((property) => (
                    <article className="ops__row" key={property.id}>
                      <p className="ops__rowwhen">
                        {placeLabel(property.area, locale)}، {placeLabel(property.city, locale)}
                      </p>
                      <div>
                        <p className="ops__rowtitle">{property.title}</p>
                        <p className="ops__rowmeta">
                          {formatMoney(property.monthlyRent, locale)}
                          {' · '}
                          {L(
                            `${property.requests} طلب`,
                            `${property.requests} request${property.requests === 1 ? '' : 's'}`,
                          )}
                          {' · '}
                          {L('اتضافت', 'added')} {dayLine(property.createdAt, locale)}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--quiet">{word(PROPERTY, property.status, locale)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>
          </div>
        </div>
      )}
    </OpsShell>
  );
}
