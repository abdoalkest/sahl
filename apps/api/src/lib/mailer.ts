import { env } from '../env.js';
import { logger } from './logger.js';

type CodePurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'MFA_RECOVERY';

type Lang = 'ar' | 'en';

const SUBJECT: Record<Lang, Record<CodePurpose, string>> = {
  ar: {
    EMAIL_VERIFICATION: 'كود تأكيد بريدك في سهل',
    PASSWORD_RESET: 'كود استعادة كلمة السر في سهل',
    MFA_RECOVERY: 'كود استرجاع الدخول للوحة الإدارة',
  },
  en: {
    EMAIL_VERIFICATION: 'Confirm your email at SAHL',
    PASSWORD_RESET: 'Reset your SAHL password',
    MFA_RECOVERY: 'Recover desk sign-in',
  },
};

const LINE: Record<Lang, Record<CodePurpose, string>> = {
  ar: {
    EMAIL_VERIFICATION: 'استخدم الكود ده لتأكيد بريدك في سهل.',
    PASSWORD_RESET: 'استخدم الكود ده لتعيين كلمة سر جديدة في سهل.',
    MFA_RECOVERY: 'استخدم الكود ده لاسترجاع الدخول للوحة الإدارة بعد انتهاء مهلة الأربعة وعشرين ساعة.',
  },
  en: {
    EMAIL_VERIFICATION: 'Use this code to confirm your email at SAHL.',
    PASSWORD_RESET: 'Use this code to set a new password at SAHL.',
    MFA_RECOVERY: 'Use this code to recover desk sign-in once the twenty-four hour waiting period is over.',
  },
};

const FOOTER: Record<Lang, string> = {
  ar: 'الكود صالح 10 دقايق. لو مش انت اللي طلبته، تجاهل الرسالة.',
  en: 'The code is valid for 10 minutes. If you did not ask for it, ignore this message.',
};

/** True when a mail provider is configured; without it the code stays on the server. */
export const mailConfigured = Boolean(env.emailApiKey && env.emailFrom);

/**
 * One transactional message through Brevo's HTTP API. No SDK, no SMTP library:
 * a single fetch keeps the function small and the failure honest.
 */
export async function sendCodeEmail(
  to: string,
  code: string,
  purpose: CodePurpose,
  locale: 'AR' | 'EN' = 'AR',
): Promise<boolean> {
  if (!mailConfigured) return false;
  const lang: Lang = locale === 'EN' ? 'en' : 'ar';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const text = `${LINE[lang][purpose]}\n\n${code}\n\n${FOOTER[lang]}`;
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.emailApiKey as string,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'سهل', email: env.emailFrom as string },
        to: [{ email: to }],
        subject: SUBJECT[lang][purpose],
        textContent: text,
        htmlContent:
          `<div dir="${dir}" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7;color:#0c1e17">` +
          `<p>${LINE[lang][purpose]}</p>` +
          `<p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:24px 0">${code}</p>` +
          `<p style="color:#616b66">${FOOTER[lang]}</p>` +
          `<p style="color:#616b66">${lang === 'ar' ? 'سهل · طنطا' : 'SAHL · Tanta'}</p></div>`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.warn('verification_email_failed', { status: response.status, detail: detail.slice(0, 300) });
      return false;
    }
    logger.info('verification_email_sent', { purpose });
    return true;
  } catch (error) {
    logger.warn('verification_email_error', { message: error instanceof Error ? error.message : 'unknown' });
    return false;
  }
}
