import type { ReactNode } from 'react';
import { SERVICE_CATALOGUE } from '@sahl/shared';
import { SERVICE_ICONS } from '../../components/icons';
import { Logo } from '../../components/layout/Shell';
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
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { locale, pick } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  return (
    <div className="auth">
      <div className={`auth__panel ${wide ? 'auth__panel--wide' : ''}`}>
        <header className="auth__head">
          <Logo size="sm" />
          <h1 className="auth__title">{title}</h1>
          {subtitle && <p className="auth__subtitle">{subtitle}</p>}
        </header>
        <div className="auth__body">{children}</div>
        {footer && <footer className="auth__foot">{footer}</footer>}
      </div>

      <aside className="auth__brand" aria-hidden="true">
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
      </aside>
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

export function DevCodeNote({ codes }: { codes: { email?: string; phone?: string; reset?: string } }) {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const entries = Object.entries(codes).filter(([, value]) => Boolean(value));
  if (entries.length === 0) return null;
  return (
    <div className="auth__devnote">
      <strong>{tx(['كود للتجربة المحلية فقط', 'Local development code only'])}</strong>
      <p>
        {tx([
          'مفيش مزود بريد أو رسائل متوصل في النسخة دي، فالكود بيظهر هنا بدل ما يتبعت. في الإنتاج لازم يتبعت على البريد أو الموبايل.',
          'No mail or SMS provider is connected in this build, so the code appears here instead of being sent. In production it must go out by email or SMS.',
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
