import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { statusText } from '../../lib/statusText';

type Message = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  topic: string;
  message: string;
  status: 'NEW' | 'REPLIED' | 'CLOSED';
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
};

const TOPIC: Record<string, [string, string]> = {
  GENERAL: ['عام', 'General'],
  SUPPORT: ['دعم', 'Support'],
  PARTNERSHIP: ['شراكة', 'Partnership'],
  PRIVACY: ['خصوصية', 'Privacy'],
};

const STATUS: Record<string, [string, string]> = {
  NEW: ['جديد', 'New'],
  REPLIED: ['تم الرد', 'Replied'],
  CLOSED: ['مغلق', 'Closed'],
};

/** The contact inbox: every message, what was answered, and what is left. */
export function AdminInboxPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'NEW' | 'REPLIED' | 'CLOSED'>('NEW');
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = (status: typeof filter) => {
    catalogRequest<{ messages: Message[] }>(`/admin/contact-messages?status=${status}`)
      .then((result) => setMessages(result.messages))
      .catch(() => setMessages([]));
  };

  useEffect(() => {
    load(filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  async function decide(id: string, status: 'REPLIED' | 'CLOSED', words?: string) {
    setBusy(id);
    setNotice(null);
    try {
      await catalogRequest(`/admin/contact-messages/${id}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(words ? { status, reply: words } : { status }),
      });
      setOpenFor(null);
      setReply('');
      setNotice(status === 'REPLIED' ? L('الرد اتسجل.', 'The answer is recorded.') : L('الرسالة اتقفلت.', 'The message is closed.'));
      load(filter);
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('ما اتسجلش', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ops__section">
      <div className="ops__sectionhead">
        <h2 className="ops__sectiontitle">{L('رسايل التواصل', 'Contact messages')}</h2>
        <p className="ops__sectionnote">
          {L(
            'كل رسالة جاية من فورم التواصل، وحالتها والرد اللي اتبعت عليها.',
            'Every message from the contact form, with its state and the answer that went out.',
          )}
        </p>
      </div>

      <div className="ops__arow" role="tablist" aria-label={L('حالة الرسالة', 'Message state')}>
        {(['NEW', 'REPLIED', 'CLOSED', 'ALL'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            className={`ops__act${filter === value ? ' ops__act--solid' : ''}`}
            onClick={() => setFilter(value)}
          >
            {value === 'ALL' ? L('الكل', 'All') : (STATUS[value]?.[locale === 'ar' ? 0 : 1] ?? value)}
          </button>
        ))}
      </div>

      {notice && <p className="ops__notice">{notice}</p>}

      {messages !== null && messages.length === 0 && (
        <p className="ops__sectionnote">{L('مفيش رسايل في الحالة دي.', 'Nothing in this state.')}</p>
      )}

      {messages !== null && messages.length > 0 && (
        <div className="ops__list">
          {messages.map((message) => (
            <article className="ops__row" key={message.id}>
              <p className="ops__rowwhen">
                {new Date(message.createdAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')} ·{' '}
                {TOPIC[message.topic]?.[locale === 'ar' ? 0 : 1] ?? message.topic}
              </p>
              <div>
                <p className="ops__rowtitle">
                  {message.fullName} · <span dir="ltr">{message.email}</span>
                </p>
                <p className="ops__rowmeta">{message.message}</p>
                {message.reply && (
                  <p className="ops__rowmeta">
                    {L('الرد', 'Answer')}: {message.reply}
                  </p>
                )}
              </div>
              <div className="ops__rowend">
                {openFor === message.id ? (
                  <div className="ops__answer">
                    <label className="ops__field">
                      <span>{L('الرد', 'Your answer')}</span>
                      <textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={3} />
                    </label>
                    <div className="ops__arow">
                      <button
                        type="button"
                        className="ops__act ops__act--solid"
                        disabled={busy === message.id || reply.trim().length < 2}
                        onClick={() => void decide(message.id, 'REPLIED', reply.trim())}
                      >
                        {L('سجّل الرد', 'Record the answer')}
                      </button>
                      <button type="button" className="ops__act" onClick={() => setOpenFor(null)}>
                        {L('إلغاء', 'Back')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="ops__arow">
                    <span className="ops__pill">{statusText(STATUS, message.status, locale)}</span>
                    {message.status !== 'CLOSED' && (
                      <>
                        <button
                          type="button"
                          className="ops__act"
                          disabled={busy === message.id}
                          onClick={() => {
                            setOpenFor(message.id);
                            setReply('');
                          }}
                        >
                          {L('رد', 'Answer')}
                        </button>
                        <button
                          type="button"
                          className="ops__act"
                          disabled={busy === message.id}
                          onClick={() => void decide(message.id, 'CLOSED')}
                        >
                          {L('اقفل', 'Close')}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
