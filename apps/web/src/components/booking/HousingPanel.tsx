import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, ApiRequestError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { Button, Input , DateField } from '../ui/primitives';
import { fieldProblem } from '../../lib/fieldProblems';

/**
 * What a student can do on a housing page beyond reading it: write on WhatsApp
 * if the owner turned his number on, ask for an appointment to see the place,
 * and talk to the owner in the platform's own chat.
 */
export function HousingPanel({
  propertyId,
  whatsapp,
  ownerName,
  slots = [],
}: {
  propertyId: string;
  whatsapp: string | null;
  ownerName: string | null;
  /** The times the owner opened for a visit; empty means they opened none. */
  slots?: Array<{ id: string; startsAt: string }>;
}) {
  const { ar } = { ar: useLocale().locale === 'ar' };
  const { pathname } = useLocation();
  const { state } = useAuth();
  const signedIn = state.status === 'signedIn';
  const isStudent = signedIn && state.me.user.role === 'STUDENT';

  /* One panel, two things a student can want: see the place, or take it. They
     fill the same three fields, so they are one form with a switch, not two. */
  const [intent, setIntent] = useState<'VIEWING' | 'RENT'>('VIEWING');
  const [viewing, setViewing] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  /* The time the owner opened, chosen from their list. A free time is only
     offered when the owner has opened none yet (owner, 23 Dec 2026). */
  const [slotId, setSlotId] = useState<string>(slots[0]?.id ?? '');
  const [reference, setReference] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; mine: boolean; body: string }>>([]);
  const [draft, setDraft] = useState('');
  const [chatState, setChatState] = useState<'idle' | 'sending' | 'error'>('idle');

  useEffect(() => {
    if (!isStudent) return;
    let live = true;
    void api
      .housingThreads()
      .then(async (answer) => {
        const mine = answer.threads.find((thread) => thread.property.id === propertyId);
        if (!mine || !live) return;
        const full = await api.housingThread(mine.id);
        if (!live) return;
        setThreadId(mine.id);
        setMessages(full.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [isStudent, propertyId]);

  async function askForViewing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (viewing === 'sending') return;
    const form = new FormData(event.currentTarget);
    const day = String(form.get('day') ?? '');
    const time = String(form.get('time') ?? '');
    const phone = String(form.get('phone') ?? '');
    setViewing('sending');
    setProblem(null);
    try {
      const answer = await api.requestHousing({
        propertyId,
        kind: intent,
        viewingSlotId: intent === 'VIEWING' && slotId ? slotId : undefined,
        viewingAt: intent === 'VIEWING' && !slotId ? new Date(`${day}T${time}:00`).toISOString() : undefined,
        preferredMoveIn: intent === 'RENT' ? day : undefined,
        contactPhone: phone,
        message: String(form.get('note') ?? '') || undefined,
      });
      setReference(answer.request.reference);
      setViewing('sent');
    } catch (error) {
      setViewing('error');
      const named = fieldProblem(error, ar);
      setProblem(
        error instanceof ApiRequestError && error.code === 'CONFLICT'
          ? ar
            ? 'فيه طلب مفتوح على الوحدة دي بالفعل.'
            : 'You already have an open request on this unit.'
          : named ??
            (ar
              ? 'مقدرناش نبعت الطلب. جرّب تاني.'
              : 'We could not send that. Try again.'),
      );
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || chatState === 'sending') return;
    setChatState('sending');
    try {
      let id = threadId;
      if (!id) {
        const started = await api.housingThreadStart({ propertyId, body: text });
        id = started.thread.id;
        setThreadId(id);
      } else {
        await api.housingThreadSend(id, text);
      }
      const full = await api.housingThread(id);
      setMessages(full.messages.map((m) => ({ id: m.id, mine: m.mine, body: m.body })));
      setDraft('');
      setChatState('idle');
    } catch {
      setChatState('error');
    }
  }

  /* The same door as a ride or an order: a student with an unconfirmed email
     books nothing. Housing used to be the one service that let them through, so
     the rule changed from page to page (owner, 25 Dec 2026). */
  const emailReady = !signedIn || state.status !== 'signedIn' || state.me.user.emailVerified || state.me.user.role === 'ADMIN';
  if (!emailReady) {
    return (
      <section className="housing-actions" aria-labelledby="housing-actions-title">
        <div className="housing-actions__head">
          <h2 id="housing-actions-title">{ar ? 'أكد بريدك الأول' : 'Confirm your email first'}</h2>
        </div>
        <p className="housing-actions__note">
          {ar
            ? 'الحجز والتواصل مع صاحب المكان محتاجين بريد مؤكد. بنبعت لك كود على بريدك، وتأكيده بياخد دقيقة.'
            : 'Booking and talking to the owner need a confirmed email. We send a code to your inbox, and confirming takes a minute.'}
        </p>
        <a className="sahl-btn sahl-btn--primary sahl-btn--md" href="/verify">
          {ar ? 'أكد بريدي' : 'Confirm my email'}
        </a>
      </section>
    );
  }

  return (
    <section className="housing-actions" aria-labelledby="housing-actions-title">
      <div className="housing-actions__head">
        <h2 id="housing-actions-title">{ar ? 'تكلم مع صاحب المكان' : 'Talk to the owner'}</h2>
        {whatsapp ? (
        <a
          className="sahl-btn sahl-btn--secondary sahl-btn--md"
          href={`https://wa.me/${whatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
            ar ? 'السلام عليكم، بسأل على الوحدة المعروضة على سهل.' : 'Hello, I am asking about the unit listed on SAHL.',
          )}`}
          target="_blank"
          rel="noreferrer"
        >
            {ar ? 'واتساب' : 'WhatsApp'}
            {ownerName ? ` · ${ownerName}` : ''}
          </a>
        ) : null}
      </div>
      {!whatsapp && (
        <p className="housing-actions__note">
          {ar
            ? 'صاحب المكان لسه مفتحش رقم واتساب للعرض.'
            : 'The owner has not put a WhatsApp number on this listing.'}
        </p>
      )}

      {/* A visitor with no account used to reach a dead end here: a note that
          there is no number and nothing to press (review, 22 Dec 2026). */}
      {!signedIn && (
        <div className="housing-actions__signin">
          <div className="housing-actions__row">
            <Link className="sahl-btn sahl-btn--primary sahl-btn--md" to={`/login?next=${encodeURIComponent(pathname)}`}>
              {ar ? 'سجّل دخول' : 'Sign in'}
            </Link>
            <Link className="sahl-btn sahl-btn--secondary sahl-btn--md" to={`/register?next=${encodeURIComponent(pathname)}`}>
              {ar ? 'اعمل حساب' : 'Create account'}
            </Link>
          </div>
        </div>
      )}

      {isStudent && (
        <form className="housing-actions__form" onSubmit={askForViewing} noValidate>
          <div className="housing-actions__intent" role="group" aria-label={ar ? 'إنت عايز إيه؟' : 'What do you want?'}>
            <button
              type="button"
              className={intent === 'VIEWING' ? 'is-active' : ''}
              aria-pressed={intent === 'VIEWING'}
              onClick={() => setIntent('VIEWING')}
            >
              {ar ? 'عايز أعاين' : 'I want to view it'}
            </button>
            <button
              type="button"
              className={intent === 'RENT' ? 'is-active' : ''}
              aria-pressed={intent === 'RENT'}
              onClick={() => setIntent('RENT')}
            >
              {ar ? 'عايز أستأجر' : 'I want to rent it'}
            </button>
          </div>
          {intent === 'VIEWING' ? (
            slots.length > 0 ? (
              <fieldset className="housing-actions__slots">
                <legend>{ar ? 'اختار ميعاد المعاينة' : 'Pick a viewing time'}</legend>
                {slots.map((slot) => (
                  <label key={slot.id} className={`housing-actions__slot${slotId === slot.id ? ' is-on' : ''}`}>
                    <input type="radio" name="slot" value={slot.id} checked={slotId === slot.id} onChange={() => setSlotId(slot.id)} />
                    <span>{new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(slot.startsAt))}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <div className="housing-actions__row">
                <DateField name="day" label={ar ? 'يوم المعاينة' : 'Viewing day'} locale={ar ? 'ar' : 'en'} required />
                <Input name="time" label={ar ? 'الساعة' : 'Time'} type="time" lang={ar ? 'ar-EG' : 'en-GB'} defaultValue="17:00" required />
              </div>
            )
          ) : (
            <DateField name="day" label={ar ? 'تاريخ الاستلام' : 'Move-in date'} locale={ar ? 'ar' : 'en'} required />
          )}
          <Input
            name="phone"
            label={ar ? 'موبايلك' : 'Your mobile'}
            type="tel"
            required
            maxLength={20}
            /* The number the account already holds, so a verified student does not
               type it again (review, 22 Dec 2026). */
            defaultValue={signedIn && state.status === 'signedIn' ? state.me.user.phone ?? '' : ''}
          />
          <Input name="note" label={ar ? 'ملاحظة (اختياري)' : 'Note (optional)'} maxLength={300} />
          <Button type="submit" loading={viewing === 'sending'}>
            {viewing === 'sending'
              ? ar ? 'بنبعت…' : 'Sending…'
              : intent === 'VIEWING'
                ? ar ? 'ابعت طلب المعاينة' : 'Ask for the viewing'
                : ar ? 'ابعت طلب السكن' : 'Send the request'}
          </Button>
          {viewing === 'sent' && reference && (
            <p className="housing-actions__ok">
              {ar ? 'تم. رقم الطلب ' : 'Sent. Reference '}
              <bdi>{reference}</bdi>
            </p>
          )}
          {problem && <p className="housing-actions__problem">{problem}</p>}
        </form>
      )}

      {isStudent && (
        <div className="housing-actions__chat">
          <h3>{ar ? 'شات مع صاحب المكان' : 'Chat with the owner'}</h3>
          {messages.length > 0 ? (
            <ul className="housing-chat">
              {messages.map((message) => (
                <li key={message.id} className={message.mine ? 'housing-chat__mine' : 'housing-chat__theirs'}>
                  <p>{message.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="housing-actions__note">
              {ar ? 'لسه مفيش رسايل. ابدأ إنت.' : 'No messages yet. Start the conversation.'}
            </p>
          )}
          <form onSubmit={send} className="housing-actions__send" noValidate>
            <Input
              name="message"
              required
              label={ar ? 'رسالتك' : 'Your message'}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={1000}
            />
            <Button type="submit" variant="secondary" loading={chatState === 'sending'}>
              {ar ? 'ابعت' : 'Send'}
            </Button>
          </form>
          {chatState === 'error' && (
            <p className="housing-actions__problem">{ar ? 'الرسالة مبعتتش. جرب تاني.' : 'The message did not go. Try again.'}</p>
          )}
        </div>
      )}

    </section>
  );
}
