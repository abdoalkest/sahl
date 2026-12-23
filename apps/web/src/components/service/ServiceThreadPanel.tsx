import { useEffect, useState } from 'react';
import { catalogRequest } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * The conversation about one order or one ride.
 *
 * It opens on the thing it is about — the reference is in the header, not in a
 * separate inbox the student has to match up — and it stays between the two
 * people the transaction belongs to (owner, 23 Dec 2026).
 */
export function ServiceThreadPanel({ scope, refId, title }: { scope: 'ORDER' | 'RIDE'; refId: string; title: string }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; body: string; mine: boolean; createdAt: string }>>([]);
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');

  useEffect(() => {
    let live = true;
    catalogRequest<{ thread: { id: string } }>('/threads/open', { method: 'POST', body: JSON.stringify({ scope, refId }) })
      .then(async (answer) => {
        if (!live) return;
        setThreadId(answer.thread.id);
        const full = await catalogRequest<{ messages: Array<{ id: string; body: string; mine: boolean; createdAt: string }> }>(`/threads/${answer.thread.id}`);
        if (live) setMessages(full.messages);
      })
      .catch(() => {
        if (live) setState('error');
      });
    return () => {
      live = false;
    };
  }, [scope, refId]);

  const send = async () => {
    const body = draft.trim();
    if (!body || !threadId) return;
    setState('sending');
    try {
      const answer = await catalogRequest<{ message: { id: string; body: string; mine: boolean; createdAt: string } }>(
        `/threads/${threadId}/messages`,
        { method: 'POST', body: JSON.stringify({ body }) },
      );
      setMessages((current) => [...current, answer.message]);
      setDraft('');
      setState('idle');
    } catch {
      setState('error');
    }
  };

  return (
    <section className="sthread" aria-label={L('محادثة', 'Conversation')}>
      <h2 className="sthread__title">{L('كلّم', 'Message')} {title}</h2>
      {messages.length === 0 ? (
        <p className="sthread__empty">{L('مفيش رسائل لسه — اكتب أول رسالة.', 'No messages yet. Write the first one.')}</p>
      ) : (
        <ul className="sthread__list">
          {messages.map((message) => (
            <li key={message.id} className={message.mine ? 'is-mine' : 'is-theirs'}>{message.body}</li>
          ))}
        </ul>
      )}
      {state === 'error' && <p className="sthread__empty">{L('مش قادرين نوصل للمحادثة دلوقتي.', 'Could not reach the conversation.')}</p>}
      <div className="sthread__compose">
        <textarea
          rows={2}
          value={draft}
          maxLength={1200}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={L('اكتب رسالتك', 'Write your message')}
        />
        <button type="button" disabled={state === 'sending' || draft.trim().length === 0} onClick={() => void send()}>
          {L('ابعت', 'Send')}
        </button>
      </div>
    </section>
  );
}
