import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The conversation between a student and a shop, on the offer's own page.
 *
 * A question about a dish ("is this still available tonight?") had no place to
 * go: the shop's number was on the page and the student was on their own. This
 * is the same conversation the housing pages have, for the shops
 * (owner, 25 Dec 2026).
 */
export function OfferChatPanel({ offerId, shopName }: { offerId: string; shopName: string | null }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const { state } = useAuth();
  const signedIn = state.status === 'signedIn';
  const isStudent = signedIn;

  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; mine: boolean; body: string }>>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!isStudent) return;
    let live = true;
    void api
      .offerThreads()
      .then(async (answer) => {
        const mine = answer.threads.find((thread) => thread.offer.id === offerId);
        if (!mine || !live) return;
        const full = await api.offerThread(mine.id);
        if (!live) return;
        setThreadId(mine.id);
        setMessages(full.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [isStudent, offerId]);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    setProblem(null);
    try {
      if (!threadId) {
        const created = await api.startOfferThread(offerId, body);
        setThreadId(created.thread.id);
      } else {
        await api.sendOfferMessage(threadId, body);
      }
      setDraft('');
      const fresh = threadId ? await api.offerThread(threadId) : null;
      if (fresh) setMessages(fresh.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      else {
        const list = await api.offerThreads();
        const mine = list.threads.find((thread) => thread.offer.id === offerId);
        if (mine) {
          const full = await api.offerThread(mine.id);
          setThreadId(mine.id);
          setMessages(full.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
        }
      }
    } catch (error) {
      setProblem(error instanceof ApiRequestError ? error.message : L('الرسالة ما اتبعتتش.', 'The message did not send.'));
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <section className="offer-chat" aria-labelledby="offer-chat-title">
        <h2 id="offer-chat-title" className="offer-chat__title">
          {L('اسأل المحل', 'Ask the shop')}
          {shopName ? <span className="offer-chat__who"> · {shopName}</span> : null}
        </h2>
        <p className="offer-chat__note">
          {L('سجّل دخولك عشان تسأل المحل وتتابع الرد.', 'Sign in to ask the shop and follow the answer.')}
        </p>
        <a className="sahl-btn sahl-btn--secondary sahl-btn--md" href="/login">
          {L('تسجيل الدخول', 'Sign in')}
        </a>
      </section>
    );
  }

  return (
    <section className="offer-chat" aria-labelledby="offer-chat-title">
      <h2 id="offer-chat-title" className="offer-chat__title">
        {L('اسأل المحل', 'Ask the shop')}
        {shopName ? <span className="offer-chat__who"> · {shopName}</span> : null}
      </h2>
      {messages.length > 0 && (
        <ul className="offer-chat__list">
          {messages.map((message) => (
            <li key={message.id} className={message.mine ? 'is-mine' : ''}>
              {message.body}
            </li>
          ))}
        </ul>
      )}
      <div className="offer-chat__form">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={L('اكتب سؤالك للمحل…', 'Write your question to the shop…')}
          aria-label={L('رسالتك للمحل', 'Your message to the shop')}
        />
        <Button onClick={() => void send()} loading={busy} disabled={!draft.trim()}>
          {L('ابعت', 'Send')}
        </Button>
      </div>
      {problem && <p className="offer-chat__note">{problem}</p>}
    </section>
  );
}
