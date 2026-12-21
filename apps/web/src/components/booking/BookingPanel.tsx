import { useRef, useState, type FormEvent } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, newAttemptKey } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Badge, Button, Input, Select, Textarea } from '../ui/primitives';

/**
 * The three commitments a student can make from a listing: ask for a seat on a
 * ride, send a request on a flat, or order a meal from an offer. The page never
 * decides who may do this - it sends the request and shows what the API answered,
 * including the refusals (unverified account, no seats left, kitchen closed).
 */
type Mode = 'ride' | 'housing' | 'order' | 'reserve';

type Done = { reference: string; note: string };

const COPY = {
  signInTitle: ['سجّل دخولك الأول', 'Sign in first'],
  signInBody: [
    'الطلب بيتبعت باسم حسابك، فلازم تدخل الأول. الحساب بيتوثّق بالموبايل قبل أول طلب.',
    'A request is sent from your own account, so sign in first. Your mobile is verified before your first request.',
  ],
  verifyTitle: ['وثّق حسابك الأول', 'Verify your account first'],
  verifyBody: [
    'لازم تأكيد البريد والموبايل قبل ما تبعت طلب لأي حد.',
    'Confirm your email and mobile before you send a request to anyone.',
  ],
  rideTitle: ['احجز مقعد', 'Book a seat'],
  housingTitle: ['ابعت طلب سكن', 'Send a housing request'],
  orderTitle: ['اطلب الأكلة', 'Order the meal'],
  seats: ['عدد المقاعد', 'Seats'],
  note: ['ملاحظة للسائق', 'Note for the driver'],
  message: ['رسالتك لصاحب العقار', 'Your message to the owner'],
  phone: ['رقم موبايل للتواصل', 'Contact mobile'],
  moveIn: ['تاريخ الاستلام المفضل', 'Preferred move-in'],
  quantity: ['الكمية', 'Quantity'],
  how: ['طريقة الاستلام', 'How you get it'],
  pickup: ['استلام من المكان', 'Pick up'],
  delivery: ['توصيل', 'Delivery'],
  orderNote: ['ملاحظة للمطبخ', 'Note for the kitchen'],
  street: ['العنوان بالتفصيل', 'Street address'],
  area: ['المنطقة', 'Area'],
  city: ['المدينة', 'City'],
  addressNote: ['علامة تساعد المندوب', 'Landmark for the courier'],
  submitRide: ['ابعت طلب المقعد', 'Send the seat request'],
  submitHousing: ['ابعت الطلب', 'Send the request'],
  submitOrder: ['أكّد الطلب', 'Place the order'],
  working: ['بنبعت…', 'Sending…'],
  doneRide: ['طلبك وصل للسائق', 'Your request reached the driver'],
  doneHousing: ['طلبك وصل لصاحب العقار', 'Your request reached the owner'],
  doneOrder: ['طلبك وصل للمطبخ', 'Your order reached the kitchen'],
  doneBody: [
    'الرقم المرجعي بتاعك محفوظ في لوحة حسابك، وتقدر تتابع منه الحالة.',
    'Your reference is saved in your dashboard, where you can follow the status.',
  ],
  dashboard: ['افتح لوحة حسابي', 'Open my dashboard'],
  reserveTitle: ['احجز ترابيزة', 'Book a table'],
  when: ['اليوم والوقت', 'Day and time'],
  party: ['عدد الأفراد', 'How many'],
  submitReserve: ['ابعت الحجز', 'Send the booking'],
  doneReserve: ['الحجز وصل للمكان', 'Your booking reached the place'],
  reserveFine: ['الحجز بيتأكد من المكان، وتقدر تلغي قبلها بساعتين.', 'The place confirms it, and you can cancel up to two hours before.'],
  full: ['الوقت ده متملي. جرّب وقت تاني.', 'That time is full. Try another.'],
  total: ['الإجمالي', 'Total'],
  deliveryFee: ['رسوم التوصيل', 'Delivery fee'],
  subtotal: ['قبل التوصيل', 'Before delivery'],
} as const;

const T = (key: keyof typeof COPY, ar: boolean) => (ar ? COPY[key][0] : COPY[key][1]);

export function BookingPanel({
  mode,
  targetId,
  restaurantId,
  price,
  unit,
  deliveryEnabled,
  deliveryFee,
  pickupEnabled,
}: {
  mode: Mode;
  targetId: string;
  restaurantId?: string | null;
  price: string | null;
  unit: string;
  deliveryEnabled?: boolean;
  deliveryFee?: string | null;
  pickupEnabled?: boolean;
}) {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const attemptKeyRef = useRef<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [how, setHow] = useState<'PICKUP' | 'DELIVERY'>(
    pickupEnabled === false && deliveryEnabled ? 'DELIVERY' : 'PICKUP',
  );

  if (!user) {
    return (
      <section className="booking" aria-labelledby="booking-title">
        <h2 id="booking-title" className="booking__title">{T('signInTitle', ar)}</h2>
        <p className="booking__body">{T('signInBody', ar)}</p>
        <div className="booking__actions">
          <Button to={`/login?next=${encodeURIComponent(window.location.pathname)}`}>{ar ? 'دخول' : 'Sign in'}</Button>
          <Button variant="secondary" to="/register">{ar ? 'افتح حساب' : 'Create account'}</Button>
        </div>
      </section>
    );
  }

  /* The API lets a student book on a confirmed email alone; the screen must
     not ask for more than the server does. A provider needs the mobile too. */
  if (!user.emailVerified || (user.role !== 'STUDENT' && !user.phoneVerified)) {
    return (
      <section className="booking" aria-labelledby="booking-title">
        <h2 id="booking-title" className="booking__title">{T('verifyTitle', ar)}</h2>
        <p className="booking__body">{T('verifyBody', ar)}</p>
        <div className="booking__actions">
          <Button to="/verify">{ar ? 'وثّق الحساب' : 'Verify my account'}</Button>
        </div>
      </section>
    );
  }

  if (done) {
    return (
      <section className="booking booking--done" aria-live="polite">
        <Badge tone="success">{ar ? 'تم' : 'Sent'}</Badge>
        <h2 className="booking__title">
          {T(mode === 'ride' ? 'doneRide' : mode === 'housing' ? 'doneHousing' : mode === 'reserve' ? 'doneReserve' : 'doneOrder', ar)}
        </h2>
        <p className="booking__ref">
          <span>{ar ? 'الرقم المرجعي' : 'Reference'}</span>
          <strong dir="ltr">{done.reference}</strong>
        </p>
        <p className="booking__body">{done.note}</p>
        <div className="booking__actions">
          <Button to="/dashboard/student">{T('dashboard', ar)}</Button>
          <Button variant="secondary" to={ar ? '/offers' : '/offers'}>{ar ? 'اتفرج على حاجة تانية' : 'Keep browsing'}</Button>
        </div>
      </section>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    /* The button already disables itself while busy; this closes the window
       between the click and that re-render. A second press must never be a
       second order (decision, 21 Dec 2026). */
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure(null);
    setConflict(null);
    /* One key for this attempt: if the call fails and the student presses again,
       the API sees a retry of the same order, not a second one. It is dropped
       when the attempt succeeds, so a genuinely new order gets a new key. */
    const attemptKey = attemptKeyRef.current ?? newAttemptKey();
    attemptKeyRef.current = attemptKey;
    try {
      if (mode === 'ride') {
        const answer = await api.bookRide({
          tripId: targetId,
          seats: Number(form.get('seats') ?? 1),
          note: String(form.get('note') ?? '') || undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({ reference: answer.booking.reference, note: T('doneBody', ar) });
      } else if (mode === 'housing') {
        const answer = await api.requestHousing({
          propertyId: targetId,
          message: String(form.get('message') ?? '') || undefined,
          contactPhone: String(form.get('phone') ?? ''),
          preferredMoveIn: String(form.get('moveIn') ?? '') || undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({ reference: answer.request.reference, note: T('doneBody', ar) });
      } else if (mode === 'reserve') {
        const answer = await api.reserveTable({
          restaurantId: String(restaurantId ?? ''),
          startsAt: new Date(String(form.get('startsAt'))).toISOString(),
          partySize: Number(form.get('party') ?? 2),
          contactPhone: String(form.get('phone') ?? ''),
          note: String(form.get('note') ?? '') || undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({ reference: answer.reservation.reference, note: T('reserveFine', ar) });
      } else {
        const delivery = how === 'DELIVERY';
        const answer = await api.orderFood({
          offerId: targetId,
          quantity: Number(quantity),
          fulfillmentType: how,
          note: String(form.get('note') ?? '') || undefined,
          address: delivery
            ? {
                line1: String(form.get('line1') ?? ''),
                area: String(form.get('area') ?? ''),
                city: String(form.get('city') ?? 'Tanta'),
                notes: String(form.get('addressNote') ?? '') || undefined,
                phone: String(form.get('phone') ?? ''),
              }
            : undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({
          reference: answer.order.reference,
          note: `${ar ? 'الإجمالي' : 'Total'} ${formatMoney(answer.order.total, locale)}`,
        });
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'CONFLICT') {
        setConflict(error.message);
      } else if (error instanceof ApiRequestError && error.code === 'PHONE_PENDING') {
        setFailure(
          ar
            ? 'موبايلك قيد المراجعة، هنفعّله قريب.'
            : 'Your mobile number is under review. We will activate it soon.',
        );
      } else if (error instanceof ApiRequestError && error.code === 'FORBIDDEN') {
        setFailure(ar ? 'لازم توثّق حسابك قبل الطلب.' : 'Verify your account before sending this.');
      } else if (error instanceof ApiRequestError && error.code === 'UNAUTHORIZED') {
        setFailure(ar ? 'الدخول انتهى، سجّل دخولك تاني.' : 'Your session ended. Sign in again.');
      } else {
        setFailure(ar ? 'الطلب مابعتش. جرّب تاني.' : 'The request did not go through. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  const line = mode === 'order' && price ? Number(price) * Number(quantity || 0) : null;
  const fee = mode === 'order' && how === 'DELIVERY' && deliveryFee ? Number(deliveryFee) : 0;

  return (
    <form className="booking" onSubmit={submit} aria-labelledby="booking-title">
      <h2 id="booking-title" className="booking__title">
        {T(mode === 'ride' ? 'rideTitle' : mode === 'housing' ? 'housingTitle' : mode === 'reserve' ? 'reserveTitle' : 'orderTitle', ar)}
      </h2>
      {price && (
        <p className="booking__price">
          <span className="result-card__price">{formatMoney(price, locale)}</span>
          <span className="result-card__unit">{unit}</span>
        </p>
      )}
      {mode === 'ride' && (
        <>
          <Input name="seats" type="number" min={1} max={4} defaultValue={1} required label={T('seats', ar)} />
          <Textarea name="note" rows={3} maxLength={400} label={T('note', ar)} />
        </>
      )}
      {mode === 'housing' && (
        <>
          <Input name="phone" type="tel" required defaultValue={user.phone ?? ''} label={T('phone', ar)} hint={ar ? 'بتبعت لصاحب العقار بس.' : 'Shared with the owner only.'} />
          <Input name="moveIn" type="date" label={T('moveIn', ar)} />
          <Textarea name="message" rows={4} maxLength={600} label={T('message', ar)} />
        </>
      )}
      {mode === 'reserve' && (
        <>
          <Input name="startsAt" type="datetime-local" required label={T('when', ar)} />
          <Input name="party" type="number" min={1} max={12} defaultValue={2} required label={T('party', ar)} />
          <Input name="phone" type="tel" required defaultValue={user.phone ?? ''} label={T('phone', ar)} hint={ar ? 'بيتبعت للمكان بس.' : 'Shared with the place only.'} />
          <Textarea name="note" rows={3} maxLength={400} label={T('orderNote', ar)} />
        </>
      )}
      {mode === 'order' && (
        <>
          <Input name="quantity" type="number" min={1} max={20} value={quantity} onChange={(e) => setQuantity(e.target.value)} label={T('quantity', ar)} />
          <Select name="how" label={T('how', ar)} value={how} onChange={(e) => setHow(e.target.value as 'PICKUP' | 'DELIVERY')}>
            {pickupEnabled !== false && <option value="PICKUP">{T('pickup', ar)}</option>}
            {deliveryEnabled && <option value="DELIVERY">{T('delivery', ar)}</option>}
          </Select>
          {how === 'DELIVERY' && (
            <>
              <Input name="line1" required minLength={4} maxLength={160} label={T('street', ar)} />
              <Input name="area" required minLength={2} maxLength={80} label={T('area', ar)} defaultValue={ar ? 'شارع الجيش' : 'El Geish'} />
              <Input name="city" required defaultValue="Tanta" label={T('city', ar)} />
              <Input name="phone" type="tel" required defaultValue={user.phone ?? ''} label={T('phone', ar)} />
              <Input name="addressNote" maxLength={200} label={T('addressNote', ar)} />
            </>
          )}
          <Textarea name="note" rows={3} maxLength={400} label={T('orderNote', ar)} />
          {line !== null && (
            <dl className="booking__total">
              <div><dt>{T('subtotal', ar)}</dt><dd>{formatMoney(String(line), locale)}</dd></div>
              {fee > 0 && <div><dt>{T('deliveryFee', ar)}</dt><dd>{formatMoney(String(fee), locale)}</dd></div>}
              <div className="booking__grand"><dt>{T('total', ar)}</dt><dd>{formatMoney(String(line + fee), locale)}</dd></div>
            </dl>
          )}
        </>
      )}
      {conflict && <p className="booking__conflict" role="alert">{conflict}</p>}
      {failure && <p className="booking__conflict" role="alert">{failure}</p>}
      <Button type="submit" loading={busy} block>
        {busy ? T('working', ar) : T(mode === 'ride' ? 'submitRide' : mode === 'housing' ? 'submitHousing' : mode === 'reserve' ? 'submitReserve' : 'submitOrder', ar)}
      </Button>
      <p className="booking__fine">
        {mode === 'ride' && (ar ? 'السواق بيرد على الطلب، والدفع مش مطلوب في النسخة دي.' : 'The driver answers the request. No payment is taken in this build.')}
        {mode === 'housing' && (ar ? 'الطلب مش حجز. صاحب العقار بيرد، وبعدها تتكلموا في التفاصيل.' : 'A request is not a booking. The owner answers, then you agree the details.')}
        {mode === 'order' && (ar ? 'الدفع كاش عند الاستلام في النسخة دي.' : 'Payment is cash on collection in this build.')}
        {mode === 'reserve' && T('reserveFine', ar)}
      </p>
    </form>
  );
}
