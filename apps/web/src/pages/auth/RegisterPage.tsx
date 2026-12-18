import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH, ROLE_LABELS, SELF_REGISTERABLE_ROLES, type Role } from '@sahl/shared';
import { Badge, Button, Input, Select, Textarea } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { AuthLayout, FormError } from './AuthLayout';

type Copy = readonly [string, string];

const ROLE_BLURB: Record<(typeof SELF_REGISTERABLE_ROLES)[number], Copy> = {
  STUDENT: ['سكن، توصيلات، أماكن مذاكرة وعروض.', 'Housing, rides, study spots and offers.'],
  DRIVER: ['انشر رحلات بين طنطا والجامعة بعد التوثيق.', 'Publish rides between Tanta and campus after verification.'],
  PROPERTY_OWNER: ['اعرض شقق وغرف للطلاب بعد التوثيق.', 'List flats and rooms for students after verification.'],
  RESTAURANT_OWNER: ['انشر أكل وعروض طلاب بعد التوثيق.', 'Publish food and student offers after verification.'],
};

export function RegisterPage() {
  const { locale } = useLocale();
  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const { state, register } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>('STUDENT');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  if (state.status === 'signedIn' && !submitted) {
    return <Navigate to={ROLE_HOME_PATH[state.me.user.role]} replace />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = { role, locale: locale === 'ar' ? 'AR' : 'EN' };
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string' && value.trim() !== '') body[key] = value.trim();
    }
    setBusy(true);
    setError(null);
    setFields([]);
    setSubmitted(true);
    try {
      await register(body);
      navigate('/verify', { replace: true });
    } catch (caught) {
      setSubmitted(false);
      if (caught instanceof ApiRequestError) {
        if (caught.code === 'CONFLICT') {
          setError(
            caught.message.includes('mobile')
              ? tx(['رقم الموبايل ده عليه حساب بالفعل.', 'That mobile number already has an account.'])
              : tx(['البريد ده عليه حساب بالفعل.', 'That email already has an account.']),
          );
        } else if (caught.code === 'VALIDATION_ERROR') {
          const details = (caught as ApiRequestError & { details?: unknown }).details;
          if (Array.isArray(details)) {
            setFields(details.map((issue) => String((issue as { path?: string[] }).path?.join('.') ?? '')));
          }
          setError(tx(['راجع البيانات المطلوبة.', 'Check the required details.']));
        } else {
          setError(tx(['تعذر إنشاء الحساب. جرب تاني.', 'Could not create the account. Try again.']));
        }
      } else {
        setError(tx(['تعذر إنشاء الحساب. جرب تاني.', 'Could not create the account. Try again.']));
      }
    } finally {
      setBusy(false);
    }
  }

  const invalid = (name: string) => (fields.includes(name) ? ' ' : undefined);

  return (
    <AuthLayout
      wide
      title={tx(['إنشاء حساب', 'Create an account'])}
      subtitle={tx([
        'اختار نوع الحساب الأول، وكل نوع له بياناته وقواعده.',
        'Choose the account type first. Each one has its own details and rules.',
      ])}
      footer={
        <p>
          {tx(['عندك حساب؟', 'Already have one?'])}{' '}
          <Link to="/login">{tx(['تسجيل الدخول', 'Sign in'])}</Link>
        </p>
      }
    >
      <fieldset className="auth__roles">
        <legend className="auth__legend">{tx(['نوع الحساب', 'Account type'])}</legend>
        {SELF_REGISTERABLE_ROLES.map((value) => (
          <label key={value} className={`auth__role ${role === value ? 'is-selected' : ''}`}>
            <input
              type="radio"
              name="role"
              value={value}
              checked={role === value}
              onChange={() => {
                setRole(value);
                setError(null);
                setFields([]);
              }}
            />
            <span className="auth__role-name">{ROLE_LABELS[value][locale]}</span>
            <span className="auth__role-blurb">{tx(ROLE_BLURB[value])}</span>
          </label>
        ))}
      </fieldset>

      <form className="auth__form" onSubmit={submit} noValidate>
        <div className="auth__grid">
          <Input name="fullName" label={tx(['الاسم الكامل', 'Full name'])} autoComplete="name" required />
          <Input
            name="email"
            type="email"
            label={tx(['البريد الإلكتروني', 'Email'])}
            autoComplete="email"
            dir="ltr"
            required
            error={invalid('email') ? tx(['اكتب بريد صحيح.', 'Enter a valid email.']) : undefined}
          />
          <Input
            name="phone"
            label={tx(['رقم الموبايل', 'Mobile number'])}
            hint={tx(['مثال: 01012345678', 'For example 01012345678'])}
            autoComplete="tel"
            inputMode="tel"
            dir="ltr"
            required
            error={invalid('phone') ? tx(['رقم مصري غير صحيح.', 'Not a valid Egyptian mobile number.']) : undefined}
          />
          <Input
            name="password"
            type="password"
            label={tx(['كلمة السر', 'Password'])}
            hint={tx(['٨ حروف على الأقل، فيها حرف ورقم.', 'At least 8 characters, with a letter and a number.'])}
            autoComplete="new-password"
            required
            error={invalid('password') ? tx(['كلمة السر مش مطابقة للقواعد.', 'The password does not meet the rules.']) : undefined}
          />
          {role !== 'RESTAURANT_OWNER' && (
            <Input name="city" label={tx(['المدينة', 'City'])} defaultValue={locale === 'ar' ? 'طنطا' : 'Tanta'} />
          )}
        </div>

        {role === 'STUDENT' && (
          <>
            <p className="auth__section-label">{tx(['بيانات الدراسة', 'Study details'])}</p>
            <div className="auth__grid">
              <Input name="university" label={tx(['الجامعة', 'University'])} defaultValue={tx(['جامعة طنطا', 'Tanta University'])} required />
              <Input name="faculty" label={tx(['الكلية', 'Faculty'])} required />
              <Input name="academicYear" label={tx(['السنة الدراسية', 'Academic year'])} required />
              <Input name="studentNumber" label={tx(['رقم الطالب', 'Student number'])} dir="ltr" required />
            </div>
          </>
        )}

        {role === 'RESTAURANT_OWNER' && (
          <>
            <p className="auth__section-label">{tx(['بيانات النشاط', 'Business details'])}</p>
            <div className="auth__grid">
              <Input name="businessName" label={tx(['اسم النشاط', 'Business name'])} required />
              <Select name="businessType" label={tx(['نوع النشاط', 'Business type'])} defaultValue="RESTAURANT">
                <option value="RESTAURANT">{tx(['مطعم', 'Restaurant'])}</option>
                <option value="CAFE">{tx(['كافيه', 'Cafe'])}</option>
                <option value="STORE">{tx(['متجر', 'Store'])}</option>
                <option value="SERVICE_PROVIDER">{tx(['مقدم خدمة', 'Service provider'])}</option>
              </Select>
              <Input name="area" label={tx(['المنطقة', 'Area'])} required />
              <Input name="addressLine" label={tx(['العنوان', 'Address'])} required />
              <Input
                name="businessPhone"
                label={tx(['رقم التواصل', 'Contact number'])}
                hint={tx(['موبايل أو أرضي بكود المحافظة، مثال 0403334444', 'Mobile, or a landline with its area code, e.g. 0403334444'])}
                inputMode="tel"
                dir="ltr"
                required
                error={invalid('businessPhone') ? tx(['رقم غير صحيح.', 'Not a valid number.']) : undefined}
              />
            </div>
            <Textarea name="description" label={tx(['نبذة عن النشاط', 'About the business'])} rows={3} maxLength={1000} />
          </>
        )}

        {role !== 'STUDENT' && (
          <p className="auth__hintline">
            <Badge tone="warning" dot>
              {tx(['النشر بيتفتح بعد التوثيق', 'Publishing opens after verification'])}
            </Badge>
            {tx([
              'هتقدم المستندات من لوحتك، والإدارة بتراجعها.',
              'You will submit documents from your dashboard and the team reviews them.',
            ])}
          </p>
        )}

        <FormError message={error} />
        <Button type="submit" block loading={busy}>
          {tx(['إنشاء الحساب', 'Create account'])}
        </Button>
      </form>
    </AuthLayout>
  );
}
