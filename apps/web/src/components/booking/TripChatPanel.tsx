import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The conversation between a student and a driver, on the ride's own page.
 *
 * A question about a seat ("where exactly do you stop?") had no place to go
 * when the driver published no number. This is the same conversation the
 * housing pages have, for the rides (owner, 25 Dec 2026).
 */
export function TripChatPanel({ tripId, driverName }: { tripId: string; driverName: string | null }) {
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
      .tripThreads()
      .then(async (answer) => {
        const mine = answer.threads.find((thread) => thread.trip.id === tripId);
        if (!mine || !live) return;
        const full = await api.tripThread(mine.id);
        if (!live) return;
        setThreadId(mine.id);
        setMessages(full.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [isStudent, tripId]);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    setProblem(null);
    try {
      if (!threadId) {
        const created = await api.startTripThread(tripId, body);
        setThreadId(created.thread.id);
      } else {
        await api.sendTripMessage(threadId, body);
      }
      setDraft('');
      const fresh = threadId ? await api.tripThread(threadId) : null;
      if (fresh) setMessages(fresh.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      else {
        const list = await api.tripThreads();
        const mine = list.threads.find((thread) => thread.trip.id === tripId);
        if (mine) {
          const full = await api.tripThread(mine.id);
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
          {L('اسأل السواق', 'Ask the driver')}
          {driverName ? <span className="offer-chat__who"> · {driverName}</span> : null}
        </h2>
        <p className="offer-chat__note">
          {L('سجّل دخولك عشان تسأل السواق وتتابع الرد.', 'Sign in to ask the driver and follow the answer.')}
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
        {L('اسأل السواق', 'Ask the driver')}
        {driverName ? <span className="offer-chat__who"> · {driverName}</span> : null}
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
          placeholder={L('اكتب سؤالك للسواق…', 'Write your question to the driver…')}
          aria-label={L('رسالتك للسواق', 'Your message to the driver')}
        />
        <Button onClick={() => void send()} loading={busy} disabled={!draft.trim()}>
          {L('ابعت', 'Send')}
        </Button>
      </div>
      {problem && <p className="offer-chat__note">{problem}</p>}
    </section>
  );
}
