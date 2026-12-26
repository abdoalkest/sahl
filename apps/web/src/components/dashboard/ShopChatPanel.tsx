import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest, type OfferThreadView } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The questions students ask about a shop's dishes, in one place.
 *
 * Without this the conversation existed and nobody at the shop could see it:
 * the student wrote, and the answer waited for a screen that was never built
 * (owner, 25 Dec 2026).
 */
type Message = { id: string; mine: boolean; body: string; createdAt: string };

export function ShopChatPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [threads, setThreads] = useState<OfferThreadView[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const answer = await catalogRequest<{ threads: OfferThreadView[] }>('/provider/offer-threads');
      setThreads(answer.threads);
    } catch {
      setThreads([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const open = async (id: string) => {
    setOpenId(id);
    setProblem(null);
    try {
      const answer = await catalogRequest<{ messages: Message[] }>(`/provider/offer-threads/${id}`);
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
      await catalogRequest(`/provider/offer-threads/${openId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body }),
      });
      setDraft('');
      await open(openId);
    } catch (error) {
      setProblem(error instanceof ApiRequestError ? error.message : L('الرسالة ما اتبعتتش.', 'The message did not send.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ops__section">
      <div className="ops__sectionhead">
        <h2 className="ops__sectiontitle">{L('أسئلة الطلبة', 'Questions from students')}</h2>
        <p className="ops__sectionnote">
          {L('كل سؤال عن عرض بيوصلك هنا، والرد بيوصل للطالب على طول.', 'Every question about an offer arrives here, and your answer reaches the student straight away.')}
        </p>
      </div>
      {threads === null && <p className="ops__note">{L('بنقرا المحادثات…', 'Reading the conversations…')}</p>}
      {threads && threads.length === 0 && (
        <p className="ops__note">{L('مفيش أسئلة لسه. لما طالب يسأل عن عرض، هتلاقيه هنا.', 'No questions yet. When a student asks about an offer, it shows here.')}</p>
      )}
      {threads && threads.length > 0 && (
        <div className="ops__list">
          {threads.map((thread) => (
            <article className="ops__row ops__row--wide" key={thread.id}>
              <p className="ops__rowtitle">
                {thread.with.name} · {locale === 'ar' ? thread.offer.title : thread.offer.titleEn || thread.offer.title}
              </p>
              <p className="ops__rowmeta">{new Date(thread.lastMessageAt).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}</p>
              <div className="ops__formfoot">
                <Button size="sm" variant="secondary" onClick={() => void open(thread.id)}>
                  {openId === thread.id ? L('مفتوحة', 'Open') : L('افتح المحادثة', 'Open the conversation')}
                </Button>
              </div>
              {openId === thread.id && (
                <div className="offer-chat">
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
                      placeholder={L('اكتب ردك…', 'Write your answer…')}
                      aria-label={L('ردك على الطالب', 'Your answer to the student')}
                    />
                    <Button size="sm" onClick={() => void send()} loading={busy} disabled={!draft.trim()}>
                      {L('ابعت', 'Send')}
                    </Button>
                  </div>
                  {problem && <p className="offer-chat__note">{problem}</p>}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
