import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { env } from '../env.js';
import { logger } from './logger.js';
import { notifyUser } from './notify.js';

/**
 * The assistant reads what a person uploads before a human does.
 *
 * A student card photographed on a dark table, a commercial register from the
 * wrong company, a licence that expired last year: all three used to reach the
 * admin's queue as "uploaded" and wait for someone to notice. The assistant now
 * looks first, says in plain words what is wrong, and tells the person straight
 * away, so the fix happens in minutes instead of after a rejection
 * (owner, 25 Dec 2026).
 *
 * Four answers, not two, because they lead to four different things a person
 * should do (research P0-1/P0-3, 25 Dec 2026):
 *
 *   CLEAR     — nothing to do; the admin still decides.
 *   UNCLEAR   — the right document, badly photographed: upload a clearer copy.
 *   MISMATCH  — the wrong document, an expired one, or data that does not match
 *               the account: a person has to look at it.
 *   SUSPECTED — signs of tampering, a picture of a screen instead of the paper,
 *               or the same file already on another account: refused, with the
 *               reason written out.
 *
 * It never decides. The verdict travels with the document as advice; the admin
 * still approves or refuses, and nothing here changes a request's status.
 */
export type DocumentVerdict = 'CLEAR' | 'UNCLEAR' | 'MISMATCH' | 'SUSPECTED';

export type DocumentReview = {
  verdict: DocumentVerdict;
  reasonAr: string;
  reasonEn: string;
  problemsAr: string[];
  problemsEn: string[];
  extracted: Record<string, string | null>;
};

/** What each document type has to be, in words the model can check against. */
const EXPECTED: Record<string, { ar: string; en: string }> = {
  NATIONAL_ID_FRONT: { ar: 'الوجه الأمامي لبطاقة الرقم القومي المصرية: الاسم والرقم القومي وصورة الشخص ظاهرين', en: 'the front of an Egyptian national ID: name, number and photo visible' },
  NATIONAL_ID_BACK: { ar: 'الوجه الخلفي لبطاقة الرقم القومي المصرية', en: 'the back of an Egyptian national ID' },
  STUDENT_CARD: { ar: 'كارنيه طالب ساري من جامعة أو معهد، فيه اسم الطالب والجامعة', en: 'a valid student card with the student name and the university' },
  DRIVING_LICENSE: { ar: 'رخصة قيادة مصرية سارية، فيها الاسم وتاريخ الانتهاء', en: 'a valid Egyptian driving licence with name and expiry date' },
  VEHICLE_REGISTRATION: { ar: 'رخصة تسيير المركبة وفيها رقم اللوحة والمالك', en: 'a vehicle registration with plate number and owner' },
  VEHICLE_INSURANCE: { ar: 'وثيقة تأمين على المركبة سارية', en: 'a valid vehicle insurance document' },
  COMMERCIAL_REGISTER: { ar: 'السجل التجاري للمحل أو الشركة، فيه اسم النشاط ورقم السجل', en: 'a commercial register showing the business name and register number' },
  TAX_CARD: { ar: 'البطاقة الضريبية للمحل أو الشركة', en: 'the business tax card' },
  PROPERTY_DEED: { ar: 'عقد ملكية أو محضر ملكية للوحدة السكنية', en: 'a property deed or ownership record for the unit' },
  RENTAL_RIGHT_PROOF: { ar: 'عقد إيجار أو تفويض من المالك بحق التأجير', en: 'a lease or an owner authorisation to let the unit' },
  PROFILE_PHOTO: { ar: 'صورة شخصية واضحة للوجه', en: 'a clear photo of the person' },
};

type GeminiAnswer = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };

function prompt(type: string, role: string): string {
  const expected = EXPECTED[type] ?? { ar: 'مستند رسمي', en: 'an official document' };
  return [
    'أنت مراجع مستندات في «سهل»، منصة خدمات طلبة في طنطا. بتقرا المستند اللي رفعه صاحب الحساب وبتقول رأيك بوضوح.',
    `الدور: ${role}. المستند المطلوب: ${expected.ar}.`,
    'اختار نتيجة واحدة بس:',
    '- CLEAR: المستند هو المطلوب، مقروء، وكل البيانات المهمة ظاهرة، ومش منتهي، ومفيش علامة تعديل.',
    '- UNCLEAR: هو المستند الصح بس الصورة مش واضحة (ضبابية، مقطوعة، انعكاس، إضاءة وحشة، جزء مهم مختفي).',
    '- MISMATCH: مش المستند المطلوب، أو بيخص حد/شركة تانية، أو منتهي، أو البيانات مش مطابقة.',
    '- SUSPECTED: فيه علامة تزوير أو تعديل ظاهر، أو سكرين شوت من شاشة بدل الورقة الأصلية.',
    'ممنوع تخمّن: لو حاجة مش مقروءة اكتب إنها مش واضحة، ومتألفش رقم.',
    'استخرج اللي شايفه فعلًا (وسيبه null لو مش مقروء):',
    '{"verdict":"CLEAR|UNCLEAR|MISMATCH|SUSPECTED","reasonAr":"جملة واحدة","reasonEn":"one sentence","problemsAr":["..."],"problemsEn":["..."],"extracted":{"idNumber":null,"nameOnDocument":null,"expiryDate":null,"registerNumber":null,"businessName":null}}',
  ].join('\n');
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean).slice(0, 6) : [];
}

function parse(text: string): Omit<DocumentReview, 'verdict'> & { verdict: DocumentVerdict } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const verdict = String(raw.verdict ?? '').toUpperCase();
  if (!['CLEAR', 'UNCLEAR', 'MISMATCH', 'SUSPECTED'].includes(verdict)) return null;
  const rawExtracted = (raw.extracted ?? {}) as Record<string, unknown>;
  const extracted: Record<string, string | null> = {};
  for (const key of ['idNumber', 'nameOnDocument', 'expiryDate', 'registerNumber', 'businessName']) {
    const value = rawExtracted[key];
    extracted[key] = value === null || value === undefined ? null : String(value).trim().slice(0, 120) || null;
  }
  return {
    verdict: verdict as DocumentVerdict,
    reasonAr: String(raw.reasonAr ?? '').trim().slice(0, 400) || 'رأي المراجع الآلي مش متاح.',
    reasonEn: String(raw.reasonEn ?? '').trim().slice(0, 400) || 'The automated check gave no reason.',
    problemsAr: strings(raw.problemsAr),
    problemsEn: strings(raw.problemsEn),
    extracted,
  };
}

/* ------------------------------------------------------- the rules in code */

const AR_DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

function latinDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) => AR_DIGITS[digit] ?? digit).replace(/[^\d]/g, '');
}

/** An Egyptian national ID is 14 digits and carries its own birth date. */
export function checkNationalId(raw: string | null): { ok: boolean; problemAr?: string; problemEn?: string } {
  if (!raw) return { ok: false, problemAr: 'الرقم القومي مش مقروء', problemEn: 'the national ID number is not readable' };
  const digits = latinDigits(raw);
  if (digits.length !== 14) {
    return { ok: false, problemAr: `الرقم القومي لازم ١٤ رقم، والمقروء ${digits.length}`, problemEn: `a national ID has 14 digits, ${digits.length} were read` };
  }
  const century = digits[0];
  if (century !== '2' && century !== '3') {
    return { ok: false, problemAr: 'الرقم القومي مش من شكل الأرقام المصرية', problemEn: 'the number is not in the Egyptian ID format' };
  }
  const year = Number(`${century === '2' ? '19' : '20'}${digits.slice(1, 3)}`);
  const month = Number(digits.slice(3, 5));
  const day = Number(digits.slice(5, 7));
  const born = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || day < 1 || day > 31 || born.getUTCMonth() !== month - 1) {
    return { ok: false, problemAr: 'تاريخ الميلاد جوه الرقم القومي مش صحيح', problemEn: 'the birth date inside the ID number is not valid' };
  }
  const governorate = Number(digits.slice(7, 9));
  if (governorate < 1 || governorate > 35) {
    return { ok: false, problemAr: 'كود المحافظة جوه الرقم القومي مش معروف', problemEn: 'the governorate code inside the ID number is not valid' };
  }
  return { ok: true };
}

/**
 * The last digit of an Egyptian national ID is a check digit over the other
 * thirteen. A number that fails it is not a number the state issued.
 *
 * It is a soft signal on purpose: if this arithmetic is ever wrong for a real
 * document, the paper goes to a person rather than being refused, and nobody
 * loses their account over my multiplication.
 */
export function checkDigitProblem(raw: string): { problemAr: string; problemEn: string } | null {
  const digits = latinDigits(raw);
  if (digits.length !== 14) return null;
  const weights = [2, 7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let index = 0; index < 13; index += 1) sum += Number(digits[index]) * weights[index]!;
  const expected = (11 - (sum % 11)) % 11;
  const written = Number(digits[13]);
  if (expected === written) return null;
  return {
    problemAr: 'خانة التحقق في الرقم القومي مش مطابقة — محتاج مراجعة بشرية',
    problemEn: 'the national ID check digit does not match, it needs a person to look',
  };
}

function expiryProblem(raw: string | null): { problemAr: string; problemEn: string } | null {
  if (!raw) return null;
  const digits = latinDigits(raw);
  if (digits.length < 6) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.test(raw.trim()) ? raw.trim() : `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  const when = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(when.getTime())) return null;
  if (when.getTime() < Date.now()) {
    return { problemAr: `المستند منتهي بتاريخ ${iso}`, problemEn: `the document expired on ${iso}` };
  }
  return null;
}

/** Loose name match: two shared words is a match, one is not. */
function nameProblem(documentName: string | null, accountName: string): { problemAr: string; problemEn: string } | null {
  if (!documentName) return null;
  const words = (value: string) =>
    value
      .replace(/[^\p{L}\s]/gu, ' ')
      .split(/\s+/)
      .map((word) => word.trim())
      .filter((word) => word.length > 2);
  const account = new Set(words(accountName));
  const shared = words(documentName).filter((word) => account.has(word));
  if (shared.length >= 2) return null;
  return {
    problemAr: 'الاسم على المستند مش مطابق لاسم الحساب',
    problemEn: 'the name on the document does not match the account name',
  };
}

/** The model's reading, checked against the rules above. */
/** The thirteenth digit of an Egyptian ID is the holder's sex: odd male, even female. */
export function idGender(raw: string | null): 'MALE' | 'FEMALE' | null {
  if (!raw) return null;
  const digits = latinDigits(raw);
  if (digits.length !== 14) return null;
  return Number(digits[12]) % 2 === 1 ? 'MALE' : 'FEMALE';
}

function applyRules(
  review: DocumentReview,
  input: { type: string; accountName: string; accountGender?: string | null },
): DocumentReview {
  const problemsAr = [...review.problemsAr];
  const problemsEn = [...review.problemsEn];
  const push = (problem: { problemAr: string; problemEn: string }, verdict: DocumentVerdict) => {
    problemsAr.push(problem.problemAr);
    problemsEn.push(problem.problemEn);
    if (verdict === 'SUSPECTED' || review.verdict === 'CLEAR' || review.verdict === 'UNCLEAR') {
      review.verdict = verdict;
    }
  };

  if (input.type === 'NATIONAL_ID_FRONT' || input.type === 'NATIONAL_ID_BACK') {
    const id = checkNationalId(review.extracted.idNumber ?? null);
    if (!id.ok) push({ problemAr: id.problemAr!, problemEn: id.problemEn! }, 'MISMATCH');
    else {
      const digit = checkDigitProblem(review.extracted.idNumber ?? '');
      if (digit) push(digit, 'MISMATCH');
      /* The ID carries the holder's sex. When the profile says one thing and
         the paper another, a person looks; nothing is refused (owner, 25 Dec
         2026). */
      const onPaper = idGender(review.extracted.idNumber ?? null);
      const said = (input.accountGender ?? '').toUpperCase();
      if (onPaper && (said === 'MALE' || said === 'FEMALE') && onPaper !== said) {
        push(
          {
            problemAr: 'الجنس على الرقم القومي مش مطابق لما في الحساب — محتاج مراجعة بشرية',
            problemEn: 'the sex on the national ID does not match the profile, it needs a person',
          },
          'MISMATCH',
        );
      }
    }
  }
  if (input.type === 'COMMERCIAL_REGISTER' || input.type === 'TAX_CARD') {
    const register = latinDigits(review.extracted.registerNumber ?? '');
    if (review.extracted.registerNumber && register.length < 4) {
      push({ problemAr: 'رقم السجل مش مقروء صح', problemEn: 'the register number is not readable' }, 'MISMATCH');
    }
    /* The paper is the business's, so the name on it has to be the business the
       account is selling as: a register for another shop is not a register
       (owner, 25 Dec 2026). */
    const business = nameProblem(review.extracted.businessName ?? null, input.accountName);
    if (business) {
      push(
        {
          problemAr: 'اسم النشاط على السجل مش مطابق لاسم الحساب',
          problemEn: 'the business name on the register does not match the account',
        },
        'MISMATCH',
      );
    }
  }
  const expired = expiryProblem(review.extracted.expiryDate ?? null);
  if (expired) push(expired, 'MISMATCH');
  const named = nameProblem(review.extracted.nameOnDocument ?? null, input.accountName);
  if (named) push(named, 'MISMATCH');

  if (problemsAr.length > review.problemsAr.length) {
    review.problemsAr = problemsAr;
    review.problemsEn = problemsEn;
  }
  return review;
}

/** The model call. Returns null when there is no key or the model is busy. */
export async function reviewDocument(input: {
  mimeType: string;
  bytes: Uint8Array;
  type: string;
  role: string;
  accountName: string;
  accountGender?: string | null;
}): Promise<DocumentReview | null> {
  /* The key travels under whatever name the deployment gives it: the platform's
     own variable, or the two the model provider is usually configured with. One
     name is not the contract; a key that exists is. */
  const apiKey =
    env.aiApiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    null;
  if (!apiKey) return null;
  /* Only Gemini reads pictures in this build; a text provider would answer about
     a document it never saw, which is worse than saying nothing. */
  const provider = (env.aiProvider?.trim().toLowerCase() || (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY ? 'gemini' : 'gemini'));
  if (provider !== 'gemini') return null;
  if (!input.mimeType.startsWith('image/') && input.mimeType !== 'application/pdf') return null;
  /* A 4 MB document base64s to 5.3 MB of request body: over the inline limit. */
  if (input.bytes.length > 4 * 1024 * 1024) return null;

  /* Same rule as the assistant: the configured name is tried first, then the
     models every key serves, so a wrong string in an environment variable does
     not switch the review off. */
  const models = [env.aiModel?.trim() || 'gemini-2.0-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
  for (const model of [...new Set(models)]) {
    const answer = await callOnce(model, apiKey, input);
    if (answer) return answer;
  }
  return null;
}

async function callOnce(
  model: string,
  apiKey: string,
  input: { mimeType: string; bytes: Uint8Array; type: string; role: string; accountName: string; accountGender?: string | null },
): Promise<DocumentReview | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt(input.type, input.role) },
                { inline_data: { mime_type: input.mimeType, data: Buffer.from(input.bytes).toString('base64') } },
              ],
            },
          ],
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
        }),
      },
    );
    const text = await response.text();
    if (!response.ok) {
      logger.warn('document_review_failed', { status: response.status, body: text.slice(0, 200) });
      return null;
    }
    const answer = JSON.parse(text) as GeminiAnswer;
    const body = answer.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
    const parsed = parse(body);
    return parsed ? applyRules(parsed, { type: input.type, accountName: input.accountName, accountGender: input.accountGender ?? null }) : null;
  } catch (error) {
    logger.warn('document_review_error', { error: error instanceof Error ? error.message : String(error) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The fingerprint of the bytes, so one file cannot serve two accounts. */
export function contentHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Review a document that was just uploaded, store the verdict and tell the
 * person when it needs something from them. Runs after the upload answers, so a
 * slow model never makes the upload feel slow.
 */
export async function reviewUploadedDocument(prisma: PrismaClient, documentId: string): Promise<void> {
  const document = await prisma.verificationDocument.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      type: true,
      mimeType: true,
      data: true,
      status: true,
      contentHash: true,
      verificationRequest: { select: { id: true, userId: true, role: true, user: { select: { fullName: true, gender: true } } } },
    },
  });
  if (!document || document.status === 'SUPERSEDED' || !document.data) return;

  /* The same file under a second account is the cheapest forgery there is, and
     one hash finds it (research P0-6). */
  let duplicate = false;
  if (document.contentHash) {
    const same = await prisma.verificationDocument.findFirst({
      where: {
        contentHash: document.contentHash,
        id: { not: document.id },
        status: { in: ['UPLOADED', 'ACCEPTED'] },
        verificationRequest: { userId: { not: document.verificationRequest.userId } },
      },
      select: { id: true },
    });
    duplicate = Boolean(same);
  }

  const review = await reviewDocument({
    mimeType: document.mimeType,
    bytes: document.data,
    type: document.type,
    role: document.verificationRequest.role,
    accountName: document.verificationRequest.user.fullName,
    accountGender: document.verificationRequest.user.gender ?? null,
  });
  /* The automated check is a second pair of eyes, not the door. When it cannot
     run (no key, a model that answers nothing, a timeout) the paper waits for a
     person: it is not passed, and it is not refused. Storing CLEAR here read as
     an approval to whoever opened the queue (owner, 25 Dec 2026). */
  if (!review && !duplicate) {
    await prisma.verificationDocument.update({
      where: { id: document.id },
      data: {
        aiVerdict: null,
        aiReason: 'المراجعة الآلية مش متاحة دلوقتي، والمستند مستني مراجعة بشرية.',
        aiProblems: [],
        aiCheckedAt: new Date(),
      },
    });
    return;
  }

  const result: DocumentReview = review ?? {
    verdict: 'MISMATCH',
    reasonAr: 'المراجعة الآلية مش متاحة دلوقتي، والمستند مستني مراجعة بشرية.',
    reasonEn: 'The automated check is unavailable; the document is waiting for a person.',
    problemsAr: [],
    problemsEn: [],
    extracted: {},
  };
  if (duplicate) {
    result.verdict = 'SUSPECTED';
    result.problemsAr = ['نفس الملف مرفوع على حساب تاني', ...result.problemsAr];
    result.problemsEn = ['the same file is on another account', ...result.problemsEn];
  }

  await prisma.verificationDocument.update({
    where: { id: document.id },
    data: {
      aiVerdict: result.verdict,
      aiReason: result.reasonAr,
      aiProblems: result.problemsAr,
      aiExtracted: result.extracted,
      aiCheckedAt: new Date(),
    },
  });
  if (result.verdict === 'CLEAR') return;

  const label = (EXPECTED[document.type]?.ar ?? 'المستند').replace(/^ال/, '');
  const problems = result.problemsAr.length > 0 ? result.problemsAr.join(' · ') : result.reasonAr;
  const problemsEn = result.problemsEn.length > 0 ? result.problemsEn.join(' · ') : result.reasonEn;
  const messages: Record<Exclude<DocumentVerdict, 'CLEAR'>, { ar: [string, string]; en: [string, string] }> = {
    UNCLEAR: {
      ar: ['مستندك محتاج صورة أوضح', `${label}: ${problems} ارفع صورة أوضح من نفس الصفحة، والمراجعة بتاخد لحد ٧٢ ساعة.`],
      en: ['Your document needs a clearer copy', `${label}: ${problemsEn} Upload a clearer copy from the same page; review takes up to 72 hours.`],
    },
    MISMATCH: {
      ar: ['مستندك محتاج مراجعة بشرية', `${label}: ${problems} حد من الفريق هيراجع المستند ويقول لك النتيجة خلال ٧٢ ساعة.`],
      en: ['Your document needs a human review', `${label}: ${problemsEn} Someone from the team will look at it and answer within 72 hours.`],
    },
    SUSPECTED: {
      ar: ['مستندك مرفوض', `${label}: ${problems} تقدر ترفع المستند الصح من نفس الصفحة، والمراجعة بتاخد لحد ٧٢ ساعة.`],
      en: ['Your document was refused', `${label}: ${problemsEn} You can upload the right document from the same page; review takes up to 72 hours.`],
    },
  };
  const message = messages[result.verdict];
  await notifyUser(prisma, document.verificationRequest.userId, 'VERIFICATION', message.ar, message.en, {
    documentId: document.id,
    requestId: document.verificationRequest.id,
    verdict: result.verdict,
  });
}
