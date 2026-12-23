import { useEffect, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, catalogRequest, type AdminComplaintRow, type AdminOverview } from '../../lib/api';
import { OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { DashboardShell } from '../../components/layout/Shell';
import { countLabel } from '../../lib/plural';
import { FinancePanel } from './FinancePanel';
import { AdminReportsPage } from './AdminReportsPage';
import { COMPLAINT, COMPLAINT_CATEGORY, DOCUMENT, ROLE, VERIFICATION, dayLine, phone, today, waited, word } from '../../lib/opsText';
import { AdminOffersPanel } from '../dashboard/AdminOffersPanel';
import { AdminAuditPanel } from '../../components/admin/AdminAuditPanel';
import { AdminCouponsPanel } from '../../components/admin/AdminCouponsPanel';
import { AdminInboxPanel } from '../dashboard/AdminInboxPanel';
import { AdminPagesPanel } from '../dashboard/AdminPagesPanel';
import { AdminEscalationsPanel, AdminOptionsPanel, AdminReviewsPanel, AdminUsersPanel, ComplaintRecording } from '../dashboard/AdminDeskPanels';
import { AdminOpsPanel } from '../dashboard/AdminOpsPanel';
import { AdminBusinessesPanel, AdminOrdersPanel, AdminStudySpotsPanel } from './AdminCatalogPanels';
import { AdminCharts } from './AdminCharts';
import { CafeFeeField } from '../../components/cafe/CafeFeeField';
import { Button } from '../../components/ui/primitives';

const STATE_ORDER = ['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'ADDITIONAL_DOCUMENTS_REQUIRED', 'NOT_SUBMITTED'];

export function AdminOverviewPage() {
  const { locale } = useLocale();
  /* One section, one page: the board was a single scroll with everything on it
     (owner, 22 Dec 2026). The sidebar picks the section, and only its own work
     is on the page. */
  const { section = 'overview' } = useParams();
  const show = (key: string) => section === key;
  /* Every key the sidebar can send. A key outside this list used to render a
     header and nothing else, which reads as a broken screen; now it says so
     (review, 23 Dec 2026). */
  const HANDLED = new Set([
    'overview','verification','users','complaints','transport','housing','study-spots',
    'restaurants','orders','offers','content','notifications','reports','settings','audit','coupons',
  ]);
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: AdminOverview;
    message?: string;
  }>({ status: 'loading' });
  const [complaints, setComplaints] = useState<AdminComplaintRow[] | null>(null);
  const [complaintOpen, setComplaintOpen] = useState<string | null>(null);
  const [resolution, setResolution] = useState('');
  const [complaintNote, setComplaintNote] = useState<string>('');
  const [complaintBusy, setComplaintBusy] = useState(false);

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
      .adminComplaints('OPEN')
      .then((data) => !cancelled && setComplaints(data.complaints))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadComplaints = async () => {
    try {
      const fresh = await api.adminComplaints('OPEN');
      setComplaints(fresh.complaints);
    } catch {
      // The lane keeps the rows it already has; the note below says what failed.
    }
  };

  // Opening a row marks it as being read, and leaves the box open so the answer
  // can be written straight away instead of asking for a second click.
  const markInReview = async (row: AdminComplaintRow) => {
    try {
      await api.decideComplaint(row.id, { decision: 'IN_REVIEW' });
      await loadComplaints();
      setComplaintNote(L(`الشكوى ${row.reference} بقت تحت المراجعة باسمك.`, `${row.reference} is now in review under your name.`));
    } catch (error) {
      setComplaintNote(
        error instanceof ApiRequestError ? error.message : L('مش قادر أسجل المراجعة دلوقتي.', 'Could not record that review.'),
      );
    }
  };

  const decideComplaint = async (
    row: AdminComplaintRow,
    decision: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED',
  ) => {
    const answer = resolution.trim();
    if (decision !== 'IN_REVIEW' && answer.length === 0) {
      setComplaintNote(L('اكتب الرد اللي هيوصل للطالب قبل ما تقفل الشكوى.', 'Write the answer the student will read before closing it.'));
      return;
    }
    setComplaintBusy(true);
    setComplaintNote('');
    try {
      await api.decideComplaint(row.id, { decision, resolution: answer || undefined });
      setResolution('');
      setComplaintOpen(null);
      await loadComplaints();
      setComplaintNote(
        decision === 'IN_REVIEW'
          ? L(`الشكوى ${row.reference} بقت تحت المراجعة باسمك.`, `${row.reference} is now in review under your name.`)
          : L(
              `الشكوى ${row.reference} اتقفلت، والرد وصل الطالب كإشعار واتسجل في سجل المراجعة.`,
              `${row.reference} is closed. The answer reached the student as a notification and is in the audit log.`,
            ),
      );
    } catch (error) {
      setComplaintNote(
        error instanceof ApiRequestError ? error.message : L('مش قادر أسجل القرار دلوقتي.', 'Could not record that decision.'),
      );
    } finally {
      setComplaintBusy(false);
    }
  };

  const data = state.data;
  const oldest = data?.queue[0] ?? null;
  const verified = data?.verification.find((row) => row.status === 'VERIFIED')?.count ?? 0;
  const states = [...(data?.verification ?? [])].sort(
    (a, b) => STATE_ORDER.indexOf(a.status) - STATE_ORDER.indexOf(b.status),
  );

  return (
    <DashboardShell
      role="ADMIN"
      activeKey={section}
      title={L('إدارة سهل', 'SAHL admin')}
      subtitle={
        data
          ? `${today(locale)} · ${data.totals.accounts} ${L('حساب', 'accounts')} · ${data.queue.length} ${L('مستني مراجعة', 'waiting')}`
          : today(locale)
      }
    >
      {/* The overview's own wait line belongs to the overview. On the other
          tabs it read as if the page had stalled even after their list arrived
          (review, 23 Dec 2026). */}
      {state.status === 'loading' && show('overview') && <p className="ops__state-line">{L('بنجهز الصفحة', 'Reading the platform')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}

      {show('verification') && <AdminOptionsPanel />}
      {show('complaints') && <AdminEscalationsPanel />}

      {show('complaints') && (
      <OpsSection
        title={L('الشكاوى المفتوحة', 'Open complaints')}
        note={
          complaints && complaints.length > 0
            ? `${complaints.length} ${countLabel(complaints.length, { ar: { one: 'شكوى مستنية رد', two: 'شكوتين مستنيتين رد', few: 'شكاوى مستنية رد', many: 'شكوى مستنية رد' }, en: { one: 'waiting on an answer', many: 'waiting on an answer' } }, locale)}`
            : undefined
        }
      >
        {complaintNote && <p className="ops__note">{complaintNote}</p>}
        {complaints === null && <p className="ops__state-line">{L('بنجهز الشكاوى', 'Reading complaints')}</p>}
        {complaints && complaints.length === 0 && (
          <OpsEmpty
            title={L('مفيش شكاوى مفتوحة', 'No open complaints')}
            note={L('أي شكوى الطالب يفتحها من حسابه بتظهر هنا برقمها.', 'A complaint filed from a student account lands here with its reference.')}
          />
        )}
        {complaints && complaints.length > 0 && (
          <div className="ops__list">
            {complaints.map((row) => (
              <article className="ops__row ops__row--wide" key={row.id}>
                <p className="ops__rowwhen">
                  {dayLine(row.createdAt, locale)} · {waited(row.createdAt, locale)}
                </p>
                <div>
                  <p className="ops__rowtitle">
                    {row.reference} · {word(COMPLAINT_CATEGORY, row.category, locale)}
                    {row.targetId ? ` · ${row.targetId}` : ''}
                  </p>
                  <p className="ops__rowmeta">
                    {row.reporter.fullName} · {word(ROLE, row.reporter.role, locale)} · {phone(row.reporter.phone)}
                  </p>
                  <p className="ops__rowmeta">{row.description}</p>
                  {row.hasAudio && (
                    <ComplaintRecording
                      complaintId={row.id}
                      seconds={row.audioSeconds}
                      transcript={row.audioTranscript}
                      onSaved={() => void loadComplaints()}
                    />
                  )}
                  {complaintOpen === row.id && (
                    <div className="ops__answer">
                      <label>
                        {L('الرد اللي هيوصل الطالب', 'The answer the student reads')}
                        <textarea
                          rows={2}
                          value={resolution}
                          onChange={(event) => setResolution(event.target.value)}
                        />
                      </label>
                      <div className="ops__formfoot">
                        <button
                          className="ops__act ops__act--solid"
                          type="button"
                          disabled={complaintBusy}
                          onClick={() => void decideComplaint(row, 'RESOLVED')}
                        >
                          {L('اقفلها بالرد', 'Close with the answer')}
                        </button>
                        <button
                          className="ops__act"
                          type="button"
                          disabled={complaintBusy}
                          onClick={() => void decideComplaint(row, 'REJECTED')}
                        >
                          {L('ارفضها', 'Reject it')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="ops__rowend">
                  <span className="ops__pill ops__pill--warn">{word(COMPLAINT, row.status, locale)}</span>
                  {complaintOpen === row.id ? (
                    <button className="ops__act" type="button" onClick={() => setComplaintOpen(null)}>
                      {L('إلغاء', 'Cancel')}
                    </button>
                  ) : (
                    <button
                      className="ops__act"
                      type="button"
                      disabled={complaintBusy}
                      onClick={() => {
                        setComplaintOpen(row.id);
                        setResolution('');
                        if (row.status === 'OPEN') void markInReview(row);
                      }}
                    >
                      {L('راجعها', 'Answer it')}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </OpsSection>
      )}

      {(show('housing') || show('transport')) && <AdminOpsPanel section={section === 'transport' ? 'transport' : 'housing'} />}

      {show('users') && <AdminUsersPanel />}
      {/* The three tabs that answered with an empty screen before: their keys
          were in the sidebar and no panel was listening (review, 23 Dec 2026). */}
      {show('orders') && <AdminOrdersPanel />}
      {show('restaurants') && <AdminBusinessesPanel />}
      {show('study-spots') && <AdminStudySpotsPanel />}
      {show('reviews') && <AdminReviewsPanel />}

      {data && (show('overview') || show('verification')) && (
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
                    <b>{(value as number) === 0 ? L('مفيش', 'none') : value as number}</b>
                    <span>{label as string}</span>
                  </span>
                ))}
              </div>
            </OpsSection>
          </div>
        </div>
      )}


      {show('overview') && <AdminCharts />}

      {show('reports') && (
        <>
          <AdminReportsPage />
          <FinancePanel />
        </>
      )}

      {show('notifications') && <AdminInboxPanel />}
      {show('content') && <AdminPagesPanel />}
      {show('offers') && <AdminOffersPanel />}
      {show('settings') && <CafeFeeField />}
      {/* An address someone bookmarked before the queue moved still has to
          land somewhere: the queue, not a "no such section" line (deploy
          review, 23 Dec 2026). */}
      {['review-queue', 'queue', 'review'].includes(section) && <Navigate to="/admin/queue" replace />}
      {show('audit') && <AdminAuditPanel />}
      {show('coupons') && <AdminCouponsPanel />}
      {!HANDLED.has(section) && !['review-queue', 'queue', 'review'].includes(section) && (
        <p className="ops__state-line">
          {L('القسم ده مش موجود في لوحة الإدارة.', 'That section is not part of the admin board.')}
        </p>
      )}
    </DashboardShell>
  );
}
