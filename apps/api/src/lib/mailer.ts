import { env } from '../env.js';
import { logger } from './logger.js';

type CodePurpose = 'EMAIL_VERIFICATION' | 'PHONE_VERIFICATION' | 'PASSWORD_RESET';

const SUBJECT: Record<CodePurpose, string> = {
  EMAIL_VERIFICATION: 'كود تأكيد بريدك في سهل',
  PHONE_VERIFICATION: 'كود تأكيد موبايلك في سهل',
  PASSWORD_RESET: 'كود استعادة كلمة السر في سهل',
};

const LINE: Record<CodePurpose, string> = {
  EMAIL_VERIFICATION: 'استخدم الكود ده لتأكيد بريدك في سهل.',
  PHONE_VERIFICATION: 'استخدم الكود ده لتأكيد رقم موبايلك في سهل.',
  PASSWORD_RESET: 'استخدم الكود ده لتعيين كلمة سر جديدة في سهل.',
};

/** True when a mail provider is configured; without it the code stays on the server. */
export const mailConfigured = Boolean(env.emailApiKey && env.emailFrom);

/**
 * One transactional message through Brevo's HTTP API. No SDK, no SMTP library:
 * a single fetch keeps the function small and the failure honest.
 */
export async function sendCodeEmail(to: string, code: string, purpose: CodePurpose): Promise<boolean> {
  if (!mailConfigured) return false;
  const text = `${LINE[purpose]}\n\n${code}\n\nالكود صالح 10 دقايق. لو مش انت اللي طلبته، تجاهل الرسالة.`;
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
        subject: SUBJECT[purpose],
        textContent: text,
        htmlContent:
          `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7;color:#0c1e17">` +
          `<p>${LINE[purpose]}</p>` +
          `<p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:24px 0">${code}</p>` +
          `<p style="color:#616b66">الكود صالح 10 دقايق. لو مش انت اللي طلبته، تجاهل الرسالة.</p>` +
          `<p style="color:#616b66">سهل · طنطا</p></div>`,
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
