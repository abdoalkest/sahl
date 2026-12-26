import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button, DateTimeField } from '../../components/ui/primitives';
import { OpsSection } from '../../components/layout/OpsShell';
import { api, catalogRequest, ApiRequestError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { OFFER, word } from '../../lib/opsText';
import { ImageUpload } from '../../components/ui/ImageUpload';

/**
 * The admin's offer desk. Offers belong to a restaurant, so the admin picks the
 * restaurant it is writing for; every save goes through the API's audited
 * endpoint, which records who changed what.
 */
type Offer = {
  id: string;
  title: string;
  description: string;
  price: string | null;
  originalPrice?: string | null;
  discountType: 'NONE' | 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: string | null;
  startsAt: string;
  endsAt: string;
  status: string;
  restaurantId: string | null;
  restaurantName: string | null;
  imageUrl: string | null;
};

type Restaurant = { id: string; name: string };

type Payload = { offers: Offer[]; restaurants?: Restaurant[]; restaurant?: Restaurant };

const DISCOUNT_LABEL: Record<string, { ar: string; en: string }> = {
  NONE: { ar: 'بدون خصم', en: 'No discount' },
  PERCENTAGE: { ar: 'نسبة %', en: 'Percentage %' },
  FIXED_AMOUNT: { ar: 'مبلغ ثابت', en: 'Fixed amount' },
};

/** What the offer cost before the discount, derived from the discount itself. */
/* The struck-through price is the shop's own originalPrice, read from the API.
   The panel used to divide the current price by (1 - discount) and show the
   result to the desk, so an admin approved a discount against a number nobody
   had ever written down (review, 23 Dec 2026). */
function oldPrice(offer: Offer): number | null {
  const original = offer.originalPrice === null || offer.originalPrice === undefined ? null : Number(offer.originalPrice);
  const now = offer.price === null ? null : Number(offer.price);
  if (original === null || !Number.isFinite(original) || now === null || original <= now) return null;
  return original;
}

function toInput(value: string): string {
  return value.slice(0, 16);
}

export function AdminOffersPanel({ scope = 'admin' }: { scope?: 'admin' | 'provider' }) {
  const { locale } = useLocale();
  const base = scope === 'provider' ? '/provider/offers' : '/admin/offers';
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Offer | null>(null);
  const [offerImage, setOfferImage] = useState('');

  const load = useCallback(async () => {
    try {
      const next = await catalogRequest<Payload>(base);
      setData(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نجيب العروض.', 'Could not load the offers.'));
    }
  }, [locale, base]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      restaurantId: String(form.get('restaurantId') ?? ''),
      title: String(form.get('title') ?? '').trim(),
      titleEn: String(form.get('titleEn') ?? '').trim() || null,
      description: String(form.get('description') ?? '').trim(),
      descriptionEn: String(form.get('descriptionEn') ?? '').trim() || null,
      price: String(form.get('price') ?? '').trim() || null,
      originalPrice: String(form.get('originalPrice') ?? '').trim() || null,
      discountType: String(form.get('discountType') ?? 'NONE'),
      discountValue: String(form.get('discountValue') ?? '').trim() || null,
      startsAt: new Date(String(form.get('startsAt'))).toISOString(),
      endsAt: new Date(String(form.get('endsAt'))).toISOString(),
      imageUrl: offerImage.trim() || null,
      quantityAvailable: Number(form.get('quantityAvailable')) || 0,
      preparationMinutes: Number(form.get('preparationMinutes')) || 0,
      /* How the food reaches the student. Without one of these the offer cannot
         be published, and the form never asked. */
      pickupEnabled: form.get('pickupEnabled') === 'on',
      deliveryEnabled: form.get('deliveryEnabled') === 'on',
      status: String(form.get('status') ?? 'APPROVED'),
    };
    setBusy(true);
    try {
      const init: RequestInit = {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      };
      await catalogRequest(editing ? `${base}/${editing.id}` : base, init);
      setEditing(null);
      (event.target as HTMLFormElement).reset();
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الحفظ ما تمّش.', 'The save did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  const approveOffer = async (offer: Offer) => {
    setBusy(true);
    setError(null);
    try {
      await api.approveOffer(scope, offer.id);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الاعتماد ما تمّش.', 'The approval did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (offer: Offer) => {
    setBusy(true);
    try {
      await catalogRequest(`${base}/${offer.id}`, { method: 'DELETE' });
      if (editing?.id === offer.id) setEditing(null);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('المسح ما تمّش.', 'The delete did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (offer: Offer) => {
    setEditing(offer);
    setOfferImage(offer.imageUrl ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <OpsSection
      title={L('العروض', 'Offers')}
      note={L(
        'اكتب عرض لأي محل، وحدد خصمه ووقته. كل حفظ بيتسجل في سجل المراجعة باسم اللي عمله.',
        'Write an offer for any restaurant, with its discount and its dates. Every save is written to the audit log with who did it.',
      )}
    >
      <form className="ops__form" onSubmit={submit} key={editing?.id ?? 'new'} noValidate>
        <div className="ops__grid">
          {scope === 'admin' ? (
            <label className="ops__field">
              <span>{L('المحل', 'Restaurant')}</span>
              <select name="restaurantId" defaultValue={editing?.restaurantId ?? data?.restaurants?.[0]?.id ?? ''} required>
                {(data?.restaurants ?? []).map((restaurant) => (
                  <option key={restaurant.id} value={restaurant.id}>
                    {restaurant.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="ops__field">
            <span>{L('اسم العرض', 'Offer title')}</span>
            <input name="title" defaultValue={editing?.title ?? ''} required minLength={3} />
          </label>
          <label className="ops__field">
            <span>{L('الاسم بالإنجليزي', 'Title in English')}</span>
            <input name="titleEn" defaultValue={editing ? '' : ''} dir="ltr" />
          </label>
          <label className="ops__field">
            <span>{L('السعر بعد الخصم', 'Price after the discount')}</span>
            <input name="price" defaultValue={editing?.price ?? ''} inputMode="decimal" dir="ltr" />
          </label>
          {/* The owner asked for the old price beside the new one (19 Dec 2026).
              It is the only place a struck-through price comes from. */}
          <label className="ops__field">
            <span>{L('السعر قبل الخصم (اختياري)', 'Price before the discount (optional)')}</span>
            <input name="originalPrice" defaultValue={editing?.originalPrice ?? ''} inputMode="decimal" dir="ltr" placeholder={L('مثال: 60', 'e.g. 60')} />
            <small className="ops__hint">{L('لو كتبته، لازم يكون أعلى من السعر بعد الخصم.', 'If you write it, it has to be higher than the price after the discount.')}</small>
          </label>
          <label className="ops__field">
            <span>{L('نوع الخصم', 'Discount type')}</span>
            <select name="discountType" defaultValue={editing?.discountType ?? 'NONE'}>
              {Object.entries(DISCOUNT_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {locale === 'ar' ? label.ar : label.en}
                </option>
              ))}
            </select>
          </label>
          <label className="ops__field">
            <span>{L('قيمة الخصم', 'Discount value')}</span>
            <input name="discountValue" defaultValue={editing?.discountValue ?? ''} inputMode="decimal" dir="ltr" />
          </label>
          <label className="ops__field">
            <span>{L('عدد المتاح', 'How many')}</span>
            <input name="quantityAvailable" type="number" min="0" defaultValue={editing ? '' : '20'} dir="ltr" />
          </label>
          <label className="ops__field">
            <span>{L('وقت التجهيز (دقيقة)', 'Preparation (minutes)')}</span>
            <input name="preparationMinutes" type="number" min="1" defaultValue={editing ? '' : '15'} dir="ltr" />
          </label>
          <DateTimeField
            name="startsAt"
            label={L('يبدأ', 'Starts')}
            /* A new offer starts now and runs six hours unless the shop says
               otherwise: an empty required date only stops the save. */
            defaultValue={editing ? toInput(editing.startsAt) : toInput(new Date().toISOString())}
            locale={locale === 'ar' ? 'ar' : 'en'}
            required
          />
          <DateTimeField
            name="endsAt"
            label={L('ينتهي', 'Ends')}
            defaultValue={
              editing ? toInput(editing.endsAt) : toInput(new Date(Date.now() + 6 * 3600_000).toISOString())
            }
            locale={locale === 'ar' ? 'ar' : 'en'}
            required
          />
          <label className="ops__field ops__field--wide">
            <span>{L('الوصف', 'Description')}</span>
            <input name="description" defaultValue={editing?.description ?? ''} required minLength={3} />
          </label>
          <div className="ops__field ops__field--wide">
            <ImageUpload
              kind="OFFER"
              label={L('صورة العرض', 'Offer photo')}
              value={offerImage}
              onChange={setOfferImage}
              onError={setError}
            />
          </div>
          <label className="ops__field">
            <span>{L('الاستلام', 'Pickup')}</span>
            <span className="ops__check">
              <input type="checkbox" name="pickupEnabled" defaultChecked />
              <span>{L('الطالب يستلم من المحل', 'The student picks it up')}</span>
            </span>
          </label>
          <label className="ops__field">
            <span>{L('التوصيل', 'Delivery')}</span>
            <span className="ops__check">
              <input type="checkbox" name="deliveryEnabled" />
              <span>{L('فيه توصيل', 'It can be delivered')}</span>
            </span>
          </label>
          <label className="ops__field">
            <span>{L('الحالة', 'Status')}</span>
            <select name="status" defaultValue={editing?.status ?? (scope === 'provider' ? 'PENDING_APPROVAL' : 'APPROVED')}>
              {scope === 'admin' && <option value="APPROVED">{L('منشور', 'Published')}</option>}
              <option value="PENDING_APPROVAL">{L('مستني موافقة', 'Waiting for approval')}</option>
              <option value="DRAFT">{L('مسودة', 'Draft')}</option>
            </select>
          </label>
        </div>
        {error && <p className="ops__error">{error}</p>}
        <div className="ops__act">
          <Button type="submit" loading={busy}>
            {editing ? L('احفظ التعديل', 'Save the change') : L('انشر العرض', 'Publish the offer')}
          </Button>
          {editing && (
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              {L('إلغاء التعديل', 'Cancel the edit')}
            </Button>
          )}
        </div>
      </form>

      <div className="ops__list">
        {(data?.offers ?? []).map((offer) => (
          <article className="ops__row" key={offer.id}>
            <div className="ops__rowmain">
              <b>{offer.title}</b>
              <small>
                {offer.restaurantName ?? '—'} · {word(OFFER, offer.status, locale)} ·{' '}
                {offer.discountType === 'NONE'
                  ? L('بدون خصم', 'no discount')
                  : `${offer.discountType === 'PERCENTAGE' ? `${offer.discountValue}%` : formatMoney(offer.discountValue, locale)} ${L('خصم', 'off')}`}
                {offer.price ? ` · ${L('دلوقتي', 'now')} ${formatMoney(offer.price, locale)}` : ''}
                {oldPrice(offer) ? ` · ${L('كان', 'was')} ${formatMoney(oldPrice(offer), locale)}` : ''}
              </small>
            </div>
            <span className="ops__rowact">
              {/* An offer a shop sends waits for the desk; the only way to accept
                  it used to be editing the row and changing a dropdown. */}
              {/* The desk approves; a shop cannot approve its own offer. The
                  button used to sit in the shop's own list too, and the server
                  quietly ignored the status it sent, so it looked like a shop
                  could approve itself (owner, 25 Dec 2026). */}
              {scope === 'admin' && offer.status === 'PENDING_APPROVAL' && (
                <Button size="sm" onClick={() => void approveOffer(offer)}>
                  {L('اعتماد', 'Approve')}
                </Button>
              )}
              {scope === 'provider' && offer.status === 'PENDING_APPROVAL' && (
                <span className="ops__rowmeta">{L('مستني موافقة الإدارة', 'Waiting for the desk')}</span>
              )}
              <Button size="sm" variant="secondary" onClick={() => startEdit(offer)}>
                {L('عدّل', 'Edit')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void remove(offer)}>
                {L('امسح', 'Delete')}
              </Button>
            </span>
          </article>
        ))}
      </div>
    </OpsSection>
  );
}
