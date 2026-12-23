import { forwardRef, useId, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';
import { STATUS_TONE, type StatusTone } from '@sahl/shared';
import { CheckIcon } from '../icons';

type ClassValue = string | false | null | undefined | 0 | 0n | '';

function cx(...classes: ClassValue[]): string {
  return classes.filter((value): value is string => typeof value === 'string' && value.length > 0).join(' ');
}

/* ------------------------------------------------------------------ */
/* Button                                                              */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

type ButtonOwnProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leading?: ReactNode;
  trailing?: ReactNode;
  loading?: boolean;
  block?: boolean;
  /** Renders a router link instead of a button. */
  to?: string;
};

export type ButtonProps = ButtonOwnProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { children?: ReactNode };

export function Button({
  variant = 'primary',
  size = 'md',
  leading,
  trailing,
  loading = false,
  block = false,
  to,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const classes = cx(
    'sahl-btn',
    `sahl-btn--${variant}`,
    `sahl-btn--${size}`,
    block && 'sahl-btn--block',
    loading && 'is-loading',
    className,
  );

  const content = (
    <>
      {loading ? <span className="sahl-btn__spinner" aria-hidden="true" /> : leading}
      <span className="sahl-btn__label">{children}</span>
      {!loading && trailing}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={classes} aria-disabled={disabled || loading}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" className={classes} disabled={disabled || loading} {...rest}>
      {content}
    </button>
  );
}

export function IconButton({
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cx('sahl-icon-btn', className)}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className,
}: {
  tone?: StatusTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cx('sahl-badge', `sahl-badge--${tone}`, className)}>
      {dot && <span className="sahl-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** A status string mapped to a tone and a label, so colour never depends on locale. */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  const tone = STATUS_TONE[status] ?? 'neutral';
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

export function Card({
  children,
  className,
  tone = 'default',
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
  tone?: 'default' | 'sunken' | 'accent' | 'primary';
  as?: 'div' | 'article' | 'section' | 'li';
}) {
  return <Tag className={cx('sahl-card', `sahl-card--${tone}`, className)}>{children}</Tag>;
}

/* ------------------------------------------------------------------ */
/* Fields                                                              */
/* ------------------------------------------------------------------ */

type FieldShellProps = {
  id: string;
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
};

function FieldShell({ id, label, hint, error, required, children, className }: FieldShellProps) {
  return (
    <div className={cx('sahl-field', error && 'has-error', className)}>
      {label && (
        <label className="sahl-field__label" htmlFor={id}>
          {label}
          {required && <span className="sahl-field__required" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="sahl-field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="sahl-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = {
  label?: string;
  hint?: string;
  error?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leading, trailing, className, id, required, ...rest },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required}>
      <div className={cx('sahl-input', leading && 'has-leading', trailing && 'has-trailing')}>
        {leading && <span className="sahl-input__affix sahl-input__affix--leading">{leading}</span>}
        <input
          ref={ref}
          id={fieldId}
          className={cx('sahl-input__control', className)}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          {...rest}
        />
        {trailing && (
          <span className="sahl-input__affix sahl-input__affix--trailing">{trailing}</span>
        )}
      </div>
    </FieldShell>
  );
});

export type TextareaProps = {
  label?: string;
  hint?: string;
  error?: string;
} & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ label, hint, error, className, id, required, ...rest }: TextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required}>
      <textarea
        id={fieldId}
        className={cx('sahl-textarea', className)}
        required={required}
        aria-invalid={error ? true : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

export type SelectProps = {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
} & SelectHTMLAttributes<HTMLSelectElement>;

/**
 * A date the person can read.
 *
 * A native `<input type="date">` prints its format from the browser's own
 * language, so an Arabic page showed `mm/dd/yyyy`. Three selects say the day,
 * the month and the year in the page's own language, and the value that reaches
 * the form is the same ISO date the input would have sent.
 */
export function DateField({
  name,
  label,
  required,
  defaultValue,
  value,
  onChange,
  yearsBack = 0,
  yearsForward = 1,
  locale = 'ar',
}: {
  name: string;
  label: string;
  required?: boolean;
  defaultValue?: string;
  value?: string;
  onChange?: (iso: string) => void;
  yearsBack?: number;
  yearsForward?: number;
  locale?: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  /* A required date starts on something real. Left empty, the three selects
     are blank and the whole form cannot be sent: a required field should never
     wait for the person to guess that they must pick a year. */
  const fallback = required && !value && !defaultValue ? new Date(Date.now() + 86_400_000) : null;
  const initial = (value || defaultValue) ? new Date(value || (defaultValue as string)) : fallback;
  const [day, setDay] = useState(initial ? String(initial.getDate()) : '');
  const [month, setMonth] = useState(initial ? String(initial.getMonth()) : '');
  const [year, setYear] = useState(initial ? String(initial.getFullYear()) : '');
  const iso =
    day && month !== '' && year
      ? `${year}-${String(Number(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`
      : '';
  const emit = (nextDay: string, nextMonth: string, nextYear: string) => {
    if (!onChange) return;
    onChange(
      nextDay && nextMonth !== '' && nextYear
        ? `${nextYear}-${String(Number(nextMonth) + 1).padStart(2, '0')}-${nextDay.padStart(2, '0')}`
        : '',
    );
  };
  const today = new Date();
  const years: number[] = [];
  for (let y = today.getFullYear() - yearsBack; y <= today.getFullYear() + yearsForward; y += 1) years.push(y);
  const months = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long' }).format(new Date(2026, index, 1)),
  );
  return (
    <div className="sahl-datefield">
      <span className="sahl-datefield__label">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      <div className="sahl-datefield__row">
        <select aria-label={ar ? 'اليوم' : 'Day'} value={day} onChange={(event) => { setDay(event.target.value); emit(event.target.value, month, year); }} required={required}>
          <option value="">{ar ? 'يوم' : 'Day'}</option>
          {Array.from({ length: 31 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'الشهر' : 'Month'} value={month} onChange={(event) => { setMonth(event.target.value); emit(day, event.target.value, year); }} required={required}>
          <option value="">{ar ? 'شهر' : 'Month'}</option>
          {months.map((value, index) => (
            <option key={value} value={index}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'السنة' : 'Year'} value={year} onChange={(event) => { setYear(event.target.value); emit(day, month, event.target.value); }} required={required}>
          <option value="">{ar ? 'سنة' : 'Year'}</option>
          {years.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </div>
      <input type="hidden" name={name} value={iso} />
    </div>
  );
}

/**
 * A month the person can read.
 *
 * A native `<input type="month">` prints its month from the browser's own
 * language, so an Arabic page showed "December 2026" over an Arabic statement.
 * Two selects say the month and the year in the page's language, and the value
 * that leaves is the same `YYYY-MM` the input would have sent (owner, 23 Dec
 * 2026).
 */
export function MonthField({
  value,
  onChange,
  label,
  locale = 'ar',
  monthsBack = 12,
  monthsForward = 1,
}: {
  value: string;
  onChange: (period: string) => void;
  label: string;
  locale?: 'ar' | 'en';
  monthsBack?: number;
  monthsForward?: number;
}) {
  const ar = locale === 'ar';
  const [yearPart, monthPart] = value.split('-');
  const year = yearPart ?? '';
  const month = monthPart ?? '01';
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long' }).format(new Date(2026, index, 1)),
  );
  const years: number[] = [];
  for (let y = now.getFullYear() - Math.ceil(monthsBack / 12); y <= now.getFullYear() + monthsForward; y += 1) years.push(y);
  const emit = (nextMonth: string, nextYear: string) => onChange(`${nextYear}-${String(Number(nextMonth) + 1).padStart(2, '0')}`);
  return (
    <div className="sahl-datefield sahl-datefield--month">
      <span className="sahl-datefield__label">{label}</span>
      <div className="sahl-datefield__row">
        <select aria-label={ar ? 'الشهر' : 'Month'} value={String(Number(month) - 1)} onChange={(event) => emit(event.target.value, year)}>
          {months.map((name, index) => (
            <option key={name} value={index}>{name}</option>
          ))}
        </select>
        <select aria-label={ar ? 'السنة' : 'Year'} value={year} onChange={(event) => emit(String(Number(month) - 1), event.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * A date and a time the person can read. Same reason as DateField: a native
 * datetime input printed an American format inside an Arabic page. The value
 * that reaches the form is an ISO timestamp.
 */
export function DateTimeField({
  name,
  label,
  required,
  defaultValue,
  locale = 'ar',
}: {
  name: string;
  label: string;
  required?: boolean;
  defaultValue?: string;
  locale?: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const initial = defaultValue ? new Date(defaultValue) : null;
  const [day, setDay] = useState(initial ? String(initial.getDate()) : '');
  const [month, setMonth] = useState(initial ? String(initial.getMonth()) : '');
  const [year, setYear] = useState(initial ? String(initial.getFullYear()) : '');
  const [hour, setHour] = useState(initial ? String(((initial.getHours() + 11) % 12) + 1) : '');
  const [minute, setMinute] = useState(initial ? String(initial.getMinutes()).padStart(2, '0') : '');
  const [meridiem, setMeridiem] = useState(initial && initial.getHours() >= 12 ? 'pm' : 'am');
  const iso =
    day && month !== '' && year && hour
      ? (() => {
          const h24 = (Number(hour) % 12) + (meridiem === 'pm' ? 12 : 0);
          const local = new Date(Number(year), Number(month), Number(day), h24, Number(minute || 0));
          return local.toISOString();
        })()
      : '';
  const today = new Date();
  const years = [today.getFullYear(), today.getFullYear() + 1];
  const months = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long' }).format(new Date(2026, index, 1)),
  );
  return (
    <div className="sahl-datefield">
      <span className="sahl-datefield__label">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      <div className="sahl-datefield__row">
        <select aria-label={ar ? 'اليوم' : 'Day'} value={day} onChange={(event) => setDay(event.target.value)} required={required}>
          <option value="">{ar ? 'يوم' : 'Day'}</option>
          {Array.from({ length: 31 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'الشهر' : 'Month'} value={month} onChange={(event) => setMonth(event.target.value)} required={required}>
          <option value="">{ar ? 'شهر' : 'Month'}</option>
          {months.map((value, index) => (
            <option key={value} value={index}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'السنة' : 'Year'} value={year} onChange={(event) => setYear(event.target.value)} required={required}>
          <option value="">{ar ? 'سنة' : 'Year'}</option>
          {years.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </div>
      <div className="sahl-datefield__row sahl-datefield__row--time">
        <select aria-label={ar ? 'الساعة' : 'Hour'} value={hour} onChange={(event) => setHour(event.target.value)} required={required}>
          <option value="">{ar ? 'ساعة' : 'Hour'}</option>
          {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'الدقيقة' : 'Minute'} value={minute} onChange={(event) => setMinute(event.target.value)}>
          {['00', '15', '30', '45'].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <select aria-label={ar ? 'ص/م' : 'am/pm'} value={meridiem} onChange={(event) => setMeridiem(event.target.value)}>
          <option value="am">{ar ? 'ص' : 'am'}</option>
          <option value="pm">{ar ? 'م' : 'pm'}</option>
        </select>
      </div>
      <input type="hidden" name={name} value={iso} />
    </div>
  );
}

export function Select({ label, hint, error, children, className, id, required, ...rest }: SelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required}>
      <div className="sahl-select">
        <select id={fieldId} className={cx('sahl-select__control', className)} required={required} {...rest}>
          {children}
        </select>
      </div>
    </FieldShell>
  );
}

export function Checkbox({
  label,
  hint,
  error,
  id,
  ...rest
}: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className={cx('sahl-checkbox', error && 'has-error')}>
      <label className="sahl-checkbox__row" htmlFor={fieldId}>
        <input type="checkbox" id={fieldId} className="sahl-checkbox__input" {...rest} />
        <span className="sahl-checkbox__box" aria-hidden="true">
          <CheckIcon size={14} />
        </span>
        <span className="sahl-checkbox__label">{label}</span>
      </label>
      {hint && <p className="sahl-field__hint">{hint}</p>}
      {error && <p className="sahl-field__error">{error}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Loading primitives                                                  */
/* ------------------------------------------------------------------ */

export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span className="sahl-spinner" style={{ width: size, height: size }} role="status">
      <span className="sr-only">{label ?? 'Loading'}</span>
    </span>
  );
}

export function Skeleton({
  width = '100%',
  height = 16,
  radius = 'var(--radius-sm)',
}: {
  width?: number | string;
  height?: number | string;
  radius?: string;
}) {
  return (
    <span
      className="sahl-skeleton"
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}
