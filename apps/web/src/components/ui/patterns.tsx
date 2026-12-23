import { useCallback, useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { AlertIcon, CloseIcon, EmptyBoxIcon } from '../icons';
import { Button, Skeleton, Spinner } from './primitives';

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

export type TabItem = {
  id: string;
  label: string;
  /** Optional short count shown beside the label. Never a fabricated number. */
  count?: number;
};

export function Tabs({
  items,
  value,
  onChange,
  label,
  children,
}: {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  children: ReactNode;
}) {
  const baseId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent, index: number) => {
      const forward = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (forward === 0) return;
      event.preventDefault();
      // Arrow keys follow the visual order, which flips with the document
      // direction: in RTL, ArrowLeft moves to the next tab.
      const isRtl = document.documentElement.dir === 'rtl';
      const step = isRtl ? -forward : forward;
      const nextIndex = (index + step + items.length) % items.length;
      const next = items[nextIndex];
      if (!next) return;
      onChange(next.id);
      refs.current[nextIndex]?.focus();
    },
    [items, onChange],
  );

  return (
    <div className="sahl-tabs">
      <div className="sahl-tabs__list" role="tablist" aria-label={label}>
        {items.map((item, index) => {
          const selected = item.id === value;
          return (
            <button
              key={item.id}
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              className={cx('sahl-tabs__tab', selected && 'is-selected')}
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="sahl-tabs__count">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>
      {items.map((item) => (
        <div
          key={item.id}
          role="tabpanel"
          id={`${baseId}-panel-${item.id}`}
          aria-labelledby={`${baseId}-tab-${item.id}`}
          hidden={item.id !== value}
          className="sahl-tabs__panel"
        >
          {item.id === value ? children : null}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Data table                                                          */
/* ------------------------------------------------------------------ */

export type Column<Row> = {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
  align?: 'start' | 'end' | 'center';
  width?: string;
};

export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  caption,
  empty,
  loading = false,
}: {
  columns: Array<Column<Row>>;
  rows: Row[];
  getRowId: (row: Row) => string;
  caption?: string;
  empty?: ReactNode;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="sahl-table-wrap" aria-busy="true">
        <div className="sahl-table-skeleton">
          <Skeleton height={40} />
          <Skeleton height={56} />
          <Skeleton height={56} />
        </div>
      </div>
    );
  }

  if (rows.length === 0 && empty) {
    return <div className="sahl-table-wrap">{empty}</div>;
  }

  return (
    <div className="sahl-table-wrap">
      <table className="sahl-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                data-align={column.align ?? 'start'}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowId(row)}>
              {columns.map((column) => (
                <td key={column.key} data-align={column.align ?? 'start'}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closeLabel = 'Close',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      document.body.style.overflow = 'hidden';
    }
    if (!open && dialog.open) {
      dialog.close();
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className="sahl-modal"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="sahl-modal__panel">
        <div className="sahl-modal__head">
          <div>
            <h2 id={titleId} className="sahl-modal__title">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="sahl-modal__description">
                {description}
              </p>
            )}
          </div>
          <button type="button" className="sahl-icon-btn" onClick={onClose} aria-label={closeLabel}>
            <CloseIcon />
          </button>
        </div>
        {children && <div className="sahl-modal__body">{children}</div>}
        {footer && <div className="sahl-modal__footer">{footer}</div>}
      </div>
    </dialog>
  );
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */

export function EmptyState({
  icon,
  title,
  body,
  action,
  tone = 'neutral',
  compact = false,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
  tone?: 'neutral' | 'accent' | 'primary';
  compact?: boolean;
}) {
  return (
    <div className={cx('sahl-empty', `sahl-empty--${tone}`, compact && 'sahl-empty--compact')}>
      <span className="sahl-empty__icon" aria-hidden="true">
        {icon ?? <EmptyBoxIcon size={26} />}
      </span>
      <div className="sahl-empty__text">
        <p className="sahl-empty__title">{title}</p>
        {body && <p className="sahl-empty__body">{body}</p>}
      </div>
      {action && <div className="sahl-empty__action">{action}</div>}
    </div>
  );
}

/**
 * Card placeholders that hold the exact height of the real grid, so a list that
 * arrives a moment later does not push the page around. Screen readers hear one
 * status line instead of a pile of empty boxes.
 */
export function CardSkeletons({ count = 6, label }: { count?: number; label: string }) {
  return (
    <div className="catalog__cards" aria-busy="true">
      <p className="sr-only" role="status" aria-live="polite">
        {label}
      </p>
      {Array.from({ length: count }).map((_, index) => (
        <div className="result-card result-card--skeleton" key={index} aria-hidden="true">
          <div className="result-card__media skel" />
          <div className="result-card__body">
            <div className="skel skel--title" />
            <div className="skel skel--line" />
            <div className="skel skel--line skel--short" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function LoadingState({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="sahl-loading" role="status" aria-live="polite">
      <div className="sahl-loading__head">
        <Spinner />
        <span>{label}</span>
      </div>
      <div className="sahl-loading__lines">
        {Array.from({ length: lines }).map((_, index) => (
          <Skeleton key={index} height={14} width={`${88 - index * 12}%`} />
        ))}
      </div>
    </div>
  );
}

export function ErrorState({
  title,
  body,
  retryLabel,
  onRetry,
}: {
  title: string;
  body: string;
  retryLabel: string;
  onRetry?: () => void;
}) {
  return (
    <div className="sahl-error" role="alert">
      <span className="sahl-error__icon" aria-hidden="true">
        <AlertIcon size={24} />
      </span>
      <div className="sahl-error__text">
        <p className="sahl-error__title">{title}</p>
        <p className="sahl-error__body">{body}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
