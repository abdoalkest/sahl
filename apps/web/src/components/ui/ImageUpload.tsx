import { useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, uploadImage } from '../../lib/api';

/**
 * A picture the owner actually uploads. The file goes to the API as its own
 * body, and what comes back is an address on this product, so the photo cannot
 * disappear when a deploy replaces the machine that took it.
 */
export function ImageUpload({
  kind,
  label,
  value,
  onChange,
  onError,
  compact,
}: {
  kind: 'PROPERTY' | 'RESTAURANT' | 'OFFER';
  label: string;
  value: string;
  onChange: (url: string) => void;
  onError?: (message: string) => void;
  compact?: boolean;
}) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setLocal(null);
    try {
      const url = await uploadImage(file, kind);
      onChange(url);
    } catch (caught) {
      const message =
        caught instanceof ApiRequestError
          ? caught.code === 'PAYLOAD_TOO_LARGE'
            ? L('الصورة أكبر من ٣ ميجا. صغّرها وجرب تاني.', 'That image is over 3 MB. Make it smaller and try again.')
            : caught.code === 'VALIDATION_ERROR'
              ? L('الملف لازم يكون صورة JPEG أو PNG أو WebP.', 'The file has to be a JPEG, PNG or WebP image.')
              : caught.message
          : L('الرفع ما تمّش.', 'The upload did not go through.');
      setLocal(message);
      onError?.(message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className={`imgup${compact ? ' imgup--compact' : ''}`}>
      <p className="imgup__label">{label}</p>
      <div className="imgup__row">
        {value ? <img className="imgup__thumb" src={value} alt="" loading="lazy" /> : <span className="imgup__empty" aria-hidden="true" />}
        <div className="imgup__acts">
          <button type="button" className="imgup__btn" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? L('بنرفع…', 'Uploading…') : value ? L('بدّل الصورة', 'Replace the photo') : L('ارفع صورة', 'Upload a photo')}
          </button>
          {value && (
            <button type="button" className="imgup__link" onClick={() => onChange('')}>
              {L('شيلها', 'Remove')}
            </button>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <p className="imgup__hint">{L('JPEG أو PNG أو WebP، لحد ٣ ميجا.', 'JPEG, PNG or WebP, up to 3 MB.')}</p>
      {local && <p className="imgup__error" role="alert">{local}</p>}
    </div>
  );
}
