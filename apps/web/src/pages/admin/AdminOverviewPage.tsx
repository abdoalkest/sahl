import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type AdminOverview } from '../../lib/api';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { DOCUMENT, ROLE, VERIFICATION, dayLine, phone, today, waited, word } from '../../lib/opsText';

const STATE_ORDER = ['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'ADDITIONAL_DOCUMENTS_REQUIRED', 'NOT_SUBMITTED'];

export function AdminOverviewPage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: AdminOverview;
    message?: string;
  }>({ status: 'loading' });
  const [phones, setPhones] = useState<{ id: string; fullName: string; phone: string; email: string }[]>([]);
  const [phoneNote, setPhoneNote] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    api
      .adminOverview()
      .then((data) => !cancelled && setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message: error instanceof ApiRequestError ? error.message : L('حصل خطأ', 'Something went wrong'),
        });
      });
    api
      .pendingPhones()
      .then((data) => !cancelled && setPhones(data.users))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmPhone = async (userId: string) => {
    try {
      await api.verifyPhone(userId);
      setPhones((rows) => rows.filter((row) => row.id !== userId));
      setPhoneNote(L('اتوثّق الموبايل، واتسجل في سجل المراجعة.', 'Mobile verified and written to the audit log.'));
    } catch (error) {
      setPhoneNote(
        error instanceof ApiRequestError ? error.message : L('مش قادر أوثّق الموبايل دلوقتي.', 'Could not verify that number.'),
      );
    }
  };

  const data = state.data;
  const oldest = data?.queue[0] ?? null;
  const verified = data?.verification.find((row) => row.status === 'VERIFIED')?.count ?? 0;
  const states = [...(data?.verification ?? [])].sort(
    (a, b) => STATE_ORDER.indexOf(a.status) - STATE_ORDER.indexOf(b.status),
  );

  return (
    <OpsShell
      eyebrow={L('لوحة المنصة · طنطا', 'The platform board · Tanta')}
      title={L('إدارة سهل', 'SAHL admin')}
      meta={
        data ? (
          <>
            <span>{today(locale)}</span>
            <span>
              <b>{data.totals.accounts}</b> {L('حساب على المنصة', 'accounts on the platform')}
            </span>
            <span>
              <b>{data.queue.length}</b> {L('مستني مراجعة', 'waiting for review')}
            </span>
          </>
        ) : (
          <span>{today(locale)}</span>
        )
      }
      status={{
        text: data
          ? data.queue.length > 0
            ? L(`${data.queue.length} طلب مستني قرارك`, `${data.queue.length} waiting on your decision`)
            : L('مفيش حاجة مستنية', 'Nothing waiting')
          : '',
        tone: data && data.queue.length > 0 ? 'warn' : 'ok',
        to: '/admin/queue',
      }}
    >
      {state.status === 'loading' && <p className="ops__state-line">{L('بنجهز الصفحة', 'Reading the platform')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}

      {phones.length > 0 && (
        <OpsSection
          title={L('موبايلات محتاجة توثيق', 'Mobiles waiting to be verified')}
          note={L(
            'مفيش رسايل SMS متوصّلة، فالتوثيق بيتم هنا بضغطة، وكل ضغطة بتتسجل باسمك ووقتها.',
            'No SMS is connected, so numbers are confirmed here by hand. Every click is logged with your name and the time.',
          )}
        >
          {phoneNote && <p className="ops__note">{phoneNote}</p>}
          <div className="ops__list">
            {phones.map((row) => (
              <div className="ops__row" key={row.id}>
                <div>
                  <b>{row.fullName}</b>
                  <span className="ops__muted"> · {phone(row.phone)} · {row.email}</span>
                </div>
                <button className="ops__act ops__act--solid" type="button" onClick={() => confirmPhone(row.id)}>
                  {L('وثّق الموبايل', 'Verify the mobile')}
                </button>
              </div>
            ))}
          </div>
        </OpsSection>
      )}

      {data && (
        <div className="ops__two">
          <div className="ops__side">
            {oldest ? (
              <section className="ops__anchor" aria-label={L('أقدم طلب مستني', 'The oldest request waiting')}>
                <p className="ops__alabel">{L('أقدم طلب مستني قرارك', 'Oldest waiting on you')}</p>
                <h2 className="ops__atitle">
                  {oldest.applicant} · {word(ROLE, oldest.role, locale)}
                </h2>
                <div className="ops__atime">
                  <b>{oldest.documents.length}</b>
                  <span>{L('مستندات مرفوعة', 'documents uploaded')}</span>
                </div>
                <p className="ops__aline">
                  {L(
                    `${phone(oldest.phone)} · ${waited(oldest.submittedAt, locale)} · اتبعت ${dayLine(oldest.submittedAt, locale)}.`,
                    `${phone(oldest.phone)} · ${waited(oldest.submittedAt, locale)} · sent ${dayLine(oldest.submittedAt, locale)}.`,
                  )}
                </p>
                <div className="ops__arow">
                  <Link className="ops__act ops__act--solid" to="/admin/queue">
                    {L('افتح قائمة المراجعة', 'Open the review queue')}
                  </Link>
                </div>
              </section>
            ) : (
              <OpsEmpty
                title={L('مفيش طلبات توثيق مستنية', 'No verification waiting')}
                note={L('كل الطلبات المرفوعة اتاخد فيها قرار.', 'Every submitted request has a decision on it.')}
              />
            )}

            <div className="ops__figures">
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {data.queue.length}
                  <small>{L('طلب', 'req.')}</small>
                </p>
                <p className="ops__figlabel">{L('مستني قرارك', 'waiting on you')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {verified}
                  <small>{L('حساب', 'accounts')}</small>
                </p>
                <p className="ops__figlabel">{L('موثّق على المنصة', 'verified')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.totals.pendingOffers + data.totals.newOrders}
                  <small>{L('بند', 'items')}</small>
                </p>
                <p className="ops__figlabel">{L('عروض وأوردرات مستنية', 'offers and orders waiting')}</p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <OpsSection
              title={L('مسار التوثيق', 'The verification lane')}
              note={L('كل الطلبات المرفوعة على المنصة', 'every request ever submitted')}
            >
              <div className="ops__rail">
                {states.map((row) => (
                  <div
                    className={`ops__state ${row.status === 'PENDING_REVIEW' ? 'ops__state--live' : ''}`}
                    key={row.status}
                  >
                    <b>{row.count}</b>
                    <span>{word(VERIFICATION, row.status, locale)}</span>
                  </div>
                ))}
              </div>
            </OpsSection>

            <OpsSection
              title={L('مستني قرارك', 'Waiting on your decision')}
              note={data.queue.length ? L(`${data.queue.length} طلب`, `${data.queue.length} requests`) : undefined}
            >
              {data.queue.length === 0 ? (
                <OpsEmpty title={L('مفيش حاجة مستنية', 'Nothing waiting')} />
              ) : (
                <div className="ops__list">
                  {data.queue.map((row) => (
                    <article className="ops__row" key={row.id}>
                      <p className="ops__rowwhen">
                        {word(ROLE, row.role, locale)} · {dayLine(row.submittedAt, locale)}
                      </p>
                      <div>
                        <p className="ops__rowtitle">{row.applicant}</p>
                        <p className="ops__rowmeta">
                          {phone(row.phone)}
                          {' · '}
                          {row.documents.map((document) => word(DOCUMENT, document.type, locale)).join(' · ')}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--warn">{waited(row.submittedAt, locale)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('المنصة في أرقام', 'The platform in numbers')}
              note={L('من الجداول مباشرة', 'counted from the tables')}
            >
              <div className="ops__tally">
                {[
                  [data.totals.students, L('طالب', 'students')],
                  [data.totals.drivers, L('سواق', 'drivers')],
                  [data.totals.owners, L('صاحب سكن', 'owners')],
                  [data.totals.restaurants, L('مطعم', 'restaurants')],
                  [data.totals.trips, L('رحلة', 'trips')],
                  [data.totals.bookings, L('حجز', 'bookings')],
                  [data.totals.properties, L('وحدة', 'units')],
                  [data.totals.housingRequests, L('طلب سكن', 'housing requests')],
                  [data.totals.offers, L('عرض', 'offers')],
                  [data.totals.orders, L('أوردر', 'orders')],
                ].map(([value, label]) => (
                  <span className="ops__tallyitem" key={String(label)}>
                    <b>{value as number}</b>
                    <span>{label as string}</span>
                  </span>
                ))}
              </div>
            </OpsSection>
          </div>
        </div>
      )}
    </OpsShell>
  );
}
