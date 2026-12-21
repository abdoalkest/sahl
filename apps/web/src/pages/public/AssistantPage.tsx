import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PublicShell } from '../../components/layout/Shell';
import { Button, Input } from '../../components/ui/primitives';
import { SparkleIcon } from '../../components/icons';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest, ApiRequestError } from '../../lib/api';
import { formatMoney } from '../../lib/format';

type Answer = {
  conversationId: string;
  answer: string;
  path: string | null;
  citations: string[];
  items: Array<{ id: string; title: string; price: string | null; area: string | null }>;
};

type Turn = { role: 'you' | 'sahl'; text: string; answer?: Answer };

const SUGGESTIONS: Array<[string, string]> = [
  ['عايز شقة قريبة من الجامعة', 'A flat near the university'],
  ['إيه العروض اللي موجودة؟', 'What offers are there?'],
  ['إزاي أحجز ترابيزة؟', 'How do I book a table?'],
  ['الدفع بيتم إزاي؟', 'How does payment work?'],
];

function Assistant() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thread, setThread] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /* Handing the conversation to a person is a request the student makes, not
     something the bot decides for him. */
  const [handoff, setHandoff] = useState<'idle' | 'asking' | 'waiting' | 'answered'>('idle');

  async function ask(text: string) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setFailure(null);
    setTurns((current) => [...current, { role: 'you', text }]);
    try {
      const answer = await catalogRequest<Answer>('/ai/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: text, locale, conversationId: thread }),
      });
      setThread(answer.conversationId);
      setTurns((current) => [...current, { role: 'sahl', text: answer.answer, answer }]);
    } catch (error) {
      setFailure(error instanceof ApiRequestError ? error.message : ar ? 'المساعد مش راضي يرد.' : 'The assistant did not answer.');
    } finally {
      setBusy(false);
    }
  }

  async function askHuman() {
    if (!thread || handoff === 'asking' || handoff === 'waiting') return;
    setHandoff('asking');
    setFailure(null);
    try {
      await catalogRequest('/ai/escalate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ conversationId: thread, reason: ar ? 'عايز أكلم حد من الفريق' : 'I want to talk to a person' }),
      });
      setHandoff('waiting');
    } catch (error) {
      setHandoff('idle');
      setFailure(error instanceof ApiRequestError ? error.message : ar ? 'مش قادر أوصل للدعم دلوقتي.' : 'Could not reach the desk just now.');
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = String(data.get('q') ?? '');
    event.currentTarget.reset();
    void ask(text);
  }

  return (
    <div className="container page-body assistant">
      {turns.length === 0 && (
        <section className="assistant__intro">
          <SparkleIcon size={26} />
          <h2>{ar ? 'اسأل، وأنا أدور لك في سهل' : 'Ask, and I search SAHL for you'}</h2>
          <p>
            {ar
              ? 'بيدور في السكن والعروض والرحلات وأماكن المذاكرة، وبيقول لك إزاي تحجز. كل نتيجة جاية من جدول حقيقي، ومفيش حاجة متألّفة.'
              : 'It searches housing, offers, rides and study spots, and explains booking. Every result comes from a real row; nothing is invented.'}
          </p>
          <ul className="assistant__chips">
            {SUGGESTIONS.map(([arText, enText]) => (
              <li key={enText}>
                <button type="button" className="assistant__chip" onClick={() => void ask(ar ? arText : enText)}>
                  {ar ? arText : enText}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {turns.length > 0 && (
        <ol className="assistant__thread">
          {turns.map((turn, index) => (
            <li key={index} className={`assistant__turn assistant__turn--${turn.role}`}>
              <p className="assistant__who">{turn.role === 'you' ? (ar ? 'أنت' : 'You') : 'SAHL'}</p>
              <p className="assistant__text">{turn.text}</p>
              {turn.answer?.items.length ? (
                <ul className="assistant__results">
                  {turn.answer.items.map((item) => (
                    <li key={item.id}>
                      <Link to={`${turn.answer?.path ?? '/services'}/${item.id}`}>
                        <span>{item.title}</span>
                        {item.price && <b>{formatMoney(item.price, locale)}</b>}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              {turn.answer?.path && (
                <Link className="assistant__more" to={turn.answer.path}>
                  {ar ? 'افتح الصفحة' : 'Open the page'}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}

      {thread && (
        <div className="assistant__handoff">
          {handoff === 'waiting' ? (
            <p className="assistant__handoffnote">
              {ar
                ? 'المحادثة اتحوّلت لفريق سهل، وهيردوا عليك هنا في نفس الشات. هيوصلك إشعار لما يردوا.'
                : 'This conversation is with the SAHL desk now. They answer here in the same thread, and you get a notification when they do.'}
            </p>
          ) : (
            <button type="button" className="assistant__human" onClick={() => void askHuman()} disabled={handoff === 'asking'}>
              {handoff === 'asking' ? (ar ? 'بنحوّلك…' : 'Handing over…') : ar ? 'مش لاقي اللي بتدور عليه؟ كلّم حد من الفريق' : 'Not finding it? Ask a person on the desk'}
            </button>
          )}
        </div>
      )}

      {failure && <p className="assistant__fail" role="alert">{failure}</p>}

      <form className="assistant__ask" onSubmit={submit}>
        <Input name="q" label={ar ? 'سؤالك' : 'Your question'} placeholder={ar ? 'مثال: عايز شقة قريبة من الجامعة' : 'e.g. a flat near the university'} maxLength={600} required />
        <Button type="submit" loading={busy}>{ar ? 'اسأل' : 'Ask'}</Button>
      </form>
    </div>
  );
}

export function AssistantPage() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  return (
    <PublicShell>
      <header className="page-head">
        <div className="container">
          <span className="eyebrow">{ar ? 'مساعد سهل' : 'SAHL assistant'}</span>
          <h1 className="page-head__title" data-reveal>
            {ar ? 'مساعد سهل' : 'The SAHL assistant'}
          </h1>
          <p className="page-head__subtitle">
            {ar ? 'بيدور لك في المنصة ويرجع بلي يعرفه بس.' : 'It searches the platform and answers with what it actually found.'}
          </p>
        </div>
      </header>
      <Assistant />
    </PublicShell>
  );
}
