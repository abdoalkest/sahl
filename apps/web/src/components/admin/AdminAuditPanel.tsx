import { useEffect, useState } from 'react';
import { catalogRequest } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { OpsEmpty, OpsSection } from '../layout/OpsShell';

/**
 * The desk's record, said in words.
 *
 * Each row is one action somebody took: who, what, on which row, and when. The
 * actions that exist today are written out in both languages; anything newer
 * shows its own code rather than a made-up sentence (owner, 23 Dec 2026).
 */
type Entry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  at: string;
};

const WORDS: Record<string, [string, string]> = {
  ACCOUNT_CLOSED: ['قفل حسابه', 'closed the account'],
  ADMIN_ACCOUNT_TAKEOVER: ['دخل على حساب عميل', 'entered a customer account'],
  CAFE_CODE_CANCELLED: ['ألغى كود كافيه', 'cancelled a cafe code'],
  CAFE_CODE_ISSUED: ['صدر كود كافيه', 'issued a cafe code'],
  CAFE_CODE_REDEEMED: ['اتستخدم كود كافيه', 'a cafe code was used'],
  COMPLAINT_DECIDED: ['حسم شكوى', 'decided a complaint'],
  CONTACT_MESSAGE_STATUS: ['حرّك رسالة تواصل', 'moved a contact message'],
  MFA_RECOVERY_COMPLETED: ['استرجاع بخطوتين نجح', 'two-step recovery completed'],
  MFA_RECOVERY_REQUESTED: ['طلب استرجاع بخطوتين', 'asked for two-step recovery'],
  MFA_RESET: ['صفّر التحقق بخطوتين', 'reset two-step verification'],
  MFA_RESET_BY_ADMIN: ['الأدمن صفّر التحقق بخطوتين', 'the desk reset two-step verification'],
  OFFER_CREATED: ['أنشأ عرض', 'created an offer'],
  OFFER_DELETED: ['حذف عرض', 'deleted an offer'],
  OFFER_DELETED_BY_SHOP: ['المحل حذف عرض', 'the shop deleted an offer'],
  OFFER_EDITED_BY_SHOP: ['المحل عدّل عرض', 'the shop edited an offer'],
  OFFER_SUBMITTED: ['بعرض للمراجعة', 'sent an offer for review'],
  OFFER_UPDATED: ['حدّث عرض', 'updated an offer'],
  OWNER_CONTACT_UPDATED: ['حدّث بيانات تواصل صاحب مكان', 'updated an owner contact'],
  PLATFORM_PAGE_UPDATED: ['عدّل صفحة', 'edited a page'],
  PREVIEW_ENDED: ['قفل تجربة العميل', 'ended a customer preview'],
  PREVIEW_STARTED: ['بدأ تجربة العميل', 'started a customer preview'],
  PROPERTY_STATUS_CHANGED: ['غيّر حالة وحدة', 'changed a unit status'],
  RESTAURANT_ACTIVATED: ['فعّل محل', 'activated a shop'],
  RESTAURANT_PROFILE_UPDATED: ['حدّث بيانات محل', 'updated a shop profile'],
  REVIEW_STATUS_CHANGED: ['غيّر حالة مراجعة', 'changed a review status'],
  SETTING_UPDATED: ['غيّر إعداد', 'changed a setting'],
  STUDY_SPOT_CREATED: ['أضاف مكان مذاكرة', 'added a study spot'],
  STUDY_SPOT_PUBLISHED: ['نشر مكان مذاكرة', 'published a study spot'],
  STUDY_SPOT_UPDATED: ['حدّث مكان مذاكرة', 'updated a study spot'],
  TRIP_CANCELLED_BY_ADMIN: ['الأدمن لغى رحلة', 'the desk cancelled a trip'],
  USER_REACTIVATED: ['فك تعليق حساب', 'lifted a suspension'],
  USER_ROLE_CHANGED: ['غيّر صلاحية حساب', 'changed an account role'],
  USER_SUSPENDED: ['علّق حساب', 'suspended an account'],
  VEHICLE_ADDED: ['أضاف عربية', 'added a vehicle'],
  VEHICLE_UPDATED: ['حدّث عربية', 'updated a vehicle'],
  VEHICLE_VERIFIED: ['وثّق عربية', 'verified a vehicle'],
  VERIFICATION_CODE_ISSUED_BY_ADMIN: ['أصدر كود توثيق', 'issued a verification code'],
  VERIFICATION_DECIDED: ['حسم طلب توثيق', 'decided a verification request'],
};

export function AdminAuditPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<Entry[] | null>(null);

  useEffect(() => {
    catalogRequest<{ entries: Entry[] }>('/admin/audit?limit=80')
      .then((answer) => setRows(answer.entries))
      .catch(() => setRows([]));
  }, []);

  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Cairo',
    }).format(new Date(iso));

  return (
    <OpsSection
      title={L('سجل التدقيق', 'Audit log')}
      note={L('كل قرار إداري مسجل باسم صاحبه ووقته.', 'Every desk decision is recorded with its actor and its time.')}
    >
      {rows === null && <p className="ops__state-line">{L('بنقرا السجل…', 'Reading the log…')}</p>}
      {rows !== null && rows.length === 0 && (
        <OpsEmpty title={L('السجل فاضي', 'The log is empty')} note={L('أول قرار إداري هيتسجل هنا.', 'The first desk decision will land here.')} />
      )}
      <ul className="ops__list">
        {(rows ?? []).map((row) => (
          <li className="ops__row" key={row.id}>
            <div>
              <p className="ops__rowtitle">
                {row.actor ?? L('النظام', 'The system')} ·{' '}
                {(() => {
                  const words = WORDS[row.action];
                  return words ? L(words[0], words[1]) : <span dir="ltr">{row.action}</span>;
                })()}
              </p>
              <p className="ops__rowmeta">
                {row.entityType}
                {row.entityId ? ` · ${row.entityId.slice(0, 12)}` : ''} · {when(row.at)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </OpsSection>
  );
}
