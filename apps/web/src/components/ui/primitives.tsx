import { forwardRef, useId } from 'react';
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
