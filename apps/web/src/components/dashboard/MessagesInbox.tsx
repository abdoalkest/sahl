import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, catalogRequest, type TripThreadView } from '../../lib/api';
import { OpsEmpty } from '../layout/OpsShell';

/**
 * The messages a ride started, for both ends of it.
 *
 * The conversation existed on the ride page and nowhere else: a driver could
 * not read it unless a student happened to open that ride, and a student could
 * not find it at all (owner, 25 Dec 2026).
 */
type Message = { id: string; mine: boolean; body: string; createdAt: string };

export function MessagesInbox({ side }: { side: 'student' | 'driver' }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [threads, setThreads] = useState<TripThreadView[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const listPath = side === 'driver' ? '/provider/trip-threads' : '/me/trip-threads';

  const load = () => {
    catalogRequest<{ threads: TripThreadView[] }>(listPath)
      .then((answer) => setThreads(answer.threads))
      .catch(() => setThreads([]));
  };

  useEffect(load, [listPath]);

  const open = async (id: string) => {
    setOpenId(id);
    setProblem(null);
    try {
      const answer = await catalogRequest<{ messages: Message[] }>(`${listPath}/${id}`);
      setMessages(answer.messages);
    } catch (error) {
      setProblem(error instanceof ApiRequestError ? error.message : L('مش قادرين نقرا المحادثة.', 'Could not read that conversation.'));
    }
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !openId) return;
    setBusy(true);
    try {
      if (side === 'driver') {
        await catalogRequest(`${listPath}/${openId}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ body }),
        });
      } else {
        await api.sendTripMessage(openId, body);
      }
      setDraft('');
      await open(openId);
      load();
    } catch (error) {
      setProblem(error instanceof ApiRequestError ? error.message : L('الرسالة ما اتبعتتش.', 'The message did not send.'));
    } finally {
      setBusy(false);
    }
  };

  if (threads === null) return <p className="ops__note">{L('بنقرا الرسايل…', 'Reading your messages…')}</p>;
  if (threads.length === 0) {
    return (
      <OpsEmpty
        title={L('مفيش رسايل لسه', 'No messages yet')}
        note={
          side === 'driver'
            ? L('لما طالب يسأل عن رحلة، السؤال يوصلك هنا.', 'When a student asks about a ride, the question lands here.')
            : L('افتح صفحة رحلة واسأل السواق، والمحادثة هتظهر هنا.', 'Open a ride and ask the driver; the conversation shows here.')
        }
      />
    );
  }

  const current = threads.find((thread) => thread.id === openId) ?? null;

  return (
    <div className="inbox">
      <ul className="inbox__list">
        {threads.map((thread) => (
          <li key={thread.id}>
            <button type="button" className={`inbox__item${thread.id === openId ? ' is-open' : ''}`} onClick={() => void open(thread.id)}>
              <span className="inbox__who">{thread.with.name}</span>
              <span className="inbox__route">
                {thread.trip.from} {locale === 'ar' ? '←' : '→'} {thread.trip.to}
              </span>
              <span className="inbox__when">
                {new Date(thread.lastMessageAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {current && (
        <section className="inbox__thread" aria-label={L('المحادثة', 'Conversation')}>
          <p className="inbox__threadhead">
            {current.with.name} · {current.trip.from} {locale === 'ar' ? '←' : '→'} {current.trip.to}
          </p>
          <ul className="offer-chat__list">
            {messages.map((message) => (
              <li key={message.id} className={message.mine ? 'is-mine' : ''}>
                {message.body}
              </li>
            ))}
          </ul>
          <div className="offer-chat__form">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={side === 'driver' ? L('اكتب ردك للطالب…', 'Write your answer…') : L('اكتب سؤالك…', 'Write your question…')}
              aria-label={L('رسالتك', 'Your message')}
            />
            <button type="button" className="ops__act ops__act--solid" disabled={busy || !draft.trim()} onClick={() => void send()}>
              {busy ? L('بنبعت…', 'Sending…') : L('ابعت', 'Send')}
            </button>
          </div>
          {problem && <p className="ops__error">{problem}</p>}
        </section>
      )}
    </div>
  );
}
