import type { ReactNode } from 'react';
import { SERVICE_CATALOGUE } from '@sahl/shared';
import { SERVICE_ICONS } from '../../components/icons';
import { LanguageToggle, Logo } from '../../components/layout/Shell';
import { useLocale } from '../../i18n/LocaleContext';

type Copy = readonly [string, string];

/**
 * One frame for every account screen: the form on the reading side, the brand
 * panel behind it. The panel is decoration, so it is hidden from screen readers
 * and drops away on small screens where the form needs the room.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  wide = false,
  bare = false,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** No brand panel: one column. */
  bare?: boolean;
  /** Two columns kept, but the form is packed so it fits one screen. */
  compact?: boolean;
}) {
  const { locale, pick } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  return (
    <div className={`auth${bare ? ' auth--bare' : ''}${compact ? ' auth--compact' : ''}`}>
      <div className={`auth__panel ${wide ? 'auth__panel--wide' : ''}`}>
        <header className="auth__head">
          <div className="auth__headrow">
            <Logo size="sm" />
            {/* The sign-in page is where a lost visitor lands first, so the
                language switch is here too (owner, 23 Dec 2026). */}
            <LanguageToggle compact />
          </div>
          <h1 className="auth__title">{title}</h1>
          {subtitle && <p className="auth__subtitle">{subtitle}</p>}
        </header>
        <div className="auth__body">{children}</div>
        {footer && <footer className="auth__foot">{footer}</footer>}
      </div>

      {!bare && <aside className="auth__brand" aria-hidden="true">
        <div className="auth__brand-top">
          <span className="auth__brand-dot" />
          {tx(['سهل · طنطا', 'SAHL · Tanta'])}
        </div>
        <p className="auth__brand-line">
          {tx(['حياتك الجامعية', 'Student life,'])}
          <br />
          <strong>{tx(['أسهل', 'made easier'])}</strong>
        </p>
        <ul className="auth__brand-services">
          {SERVICE_CATALOGUE.map((service) => {
            const Icon = SERVICE_ICONS[service.icon];
            return (
              <li key={service.key}>
                <span>
                  <Icon size={18} />
                </span>
                {pick(service.label)}
              </li>
            );
          })}
        </ul>
        <p className="auth__brand-note">
          {tx([
            'أربع خدمات، حساب واحد، وقواعد واضحة لكل دور.',
            'Four services, one account, and clear rules for every role.',
          ])}
        </p>
      </aside>}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="auth__error" role="alert">
      {message}
    </p>
  );
}

export function DevCodeNote({ codes }: { codes: { email?: string; reset?: string } }) {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const entries = Object.entries(codes).filter(([, value]) => Boolean(value));
  /* A development aid, not a product screen: it exists only in a dev build. */
  if (!import.meta.env.DEV || entries.length === 0) return null;
  return (
    <div className="auth__devnote">
      <strong>{tx(['كود للتجربة المحلية فقط', 'Local development code only'])}</strong>
      <p>
        {tx([
          'مفيش مزود بريد متوصل في النسخة دي، فالكود بيظهر هنا بدل ما يتبعت. في الإنتاج بيتبعت على بريد الحساب بس.',
          'No mail provider is connected in this build, so the code appears here instead of being sent. In production it goes out by email; there is no text message path.',
        ])}
      </p>
      <ul>
        {entries.map(([key, value]) => (
          <li key={key}>
            <span>{key}</span>
            <code>{value}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
