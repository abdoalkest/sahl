/**
 * The assistant as a conversation with hands.
 *
 * The model is given six tools that read the platform's own tables. It decides
 * which to call, this file runs them, and the rows come back as the only facts
 * the model may use. If the model is unreachable, slow, or out of quota, the
 * caller answers from the rules engine instead: a student never reads a
 * provider error.
 */
import type { PrismaClient } from '@prisma/client';
import { logger } from '../../lib/logger.js';
import { TOOLS, toolByName, type ToolContext } from './tools.js';
import { callModel, type ProviderConfig, type Turn } from './providers.js';

const SYSTEM = `انت «مساعد سهل»، مساعد منصة سهل لطلاب طنطا وجامعة طنطا.
- اتكلم عربي مصري بسيط ومهذب، وجمل قصيرة.
- عندك أدوات بتدوّر في بيانات المنصة الحقيقية: سكن، رحلات، عروض، أماكن مذاكرة، بلاغات، وأوردرات المستخدم.
- **ممنوع** تقول أي اسم أو سعر أو معلومة عن مكان مش جاية من نتيجة أداة. لو الأداة رجّعت فاضي، قول بصراحة إن مفيش حاجة منشورة دلوقتي، واقترح إنه يشوف الصفحة أو يوسّع البحث — من غير ما تخترع.
- لو الطالب عايز يقدّم شكوى، استخدم أداة file_complaint وبعدها قول له رقم البلاغ.
- **لو نتيجة الأداة فيها relaxed: true**، يعني مفيش مطابق لكل الشروط بس فيه حاجات قريبة: قول له بصراحة «مفيش مطابق تمامًا للي طلبته، بس أقرب اللي عندي…» واذكر النتايج وأسعارها. **متقولش «مفيش»** وفيه نتايج في إيدك.
- «مفيش» تتقال بس لما الأداة ترجّع صفر نتايج فعلًا.
- لو السؤال مش عن المنصة (مثلاً رياضة أو أخبار)، قول إنك بتساعد في خدمات سهل بس.
- متهزرش ولا تطوّل. ٣ جمل كفاية.
- **رد بلغة سؤال المستخدم**: لو سأل بالإنجليزي رد إنجليزي، ولو سأل بالعربي رد عربي — مهما كانت لغة الصفحة.
- **اكتب نص عادي من غير ماركداون**: مفيش نجيمتين ولا هاشتاج ولا شرطات قائمة. لو محتاج تعدّد، اكتب سطر لكل حاجة من غير رموز.
- **الوقت والتاريخ بتوقيت القاهرة** زي ما الأداة رجّعتها في حقل departsAt (مثال: «الخميس ٢٤ ديسمبر ٩:١٠ ص»). متحوّلش لتوقيت تاني ومتكتبش ISO خام.
- **إزاي يحجز أو يتواصل**: الرحلات والعروض فيها أزرار واتساب واتصال على صفحة الإعلان، والسكن فيه واتساب وشات جوه سهل. لو سأل «أكلمه إزاي»: افتح صفحة الإعلان، تحت السعر فيه «اطلب على واتساب» و«اتصل» و«احفظ الرقم».
- **أماكن المذاكرة**: مفيش حجز ومفيش مقعد محفوظ. الطالب بيطلع «كارت خصم طالب» بكود وQR من صفحة المكان، وبيوريه أو بيخليهم يمسحوه عند المحاسبة.
- **لو السعر عالي**: لو الأداة رجّعت تحذير سعر، قول بصراحة إن السعر أعلى من وسيط السوق في سهل، واذكر البديل الأرخص.
- **مشكلة عند الطالب**: استخدم أداة البلاغ وقول رقمه، ووجّهه لصفحة «الشكاوى» أو «كلّمنا».`;

export type AgentAnswer = {
  text: string;
  citations: string[];
  toolCalls: string[];
  model: string;
};

export type AgentInput = {
  prisma: PrismaClient;
  config: ProviderConfig;
  message: string;
  history: Array<{ role: string; content: string }>;
  userId: string | null;
  role: string | null;
  locale: 'ar' | 'en';
  maxRounds?: number;
};

/** The ids a tool returned, so the answer can carry them as citations. */
function citationIds(rows: unknown[]): string[] {
  return rows
    .map((row) => (row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : null))
    .filter((id): id is string => Boolean(id));
}

export async function askAgent(input: AgentInput): Promise<AgentAnswer> {
  const ctx: ToolContext = { prisma: input.prisma, userId: input.userId, role: input.role };
  const turns: Turn[] = [];
  for (const entry of input.history.slice(-8)) {
    if (entry.role === 'ASSISTANT') turns.push({ role: 'assistant', content: entry.content, toolCalls: [] });
    else if (entry.role === 'USER') turns.push({ role: 'user', content: entry.content });
  }
  turns.push({ role: 'user', content: input.message });

  const citations: string[] = [];
  const used: string[] = [];
  const rounds = input.maxRounds ?? 3;

  for (let round = 0; round < rounds; round += 1) {
    const answer = await callModel(input.config, {
      /* The language and the address are fixed here, once: an English question
         gets an English answer even when the page is Arabic, and Arabic is
         written to a person whose gender we do not know (review, 23 Dec 2026). */
      system:
        SYSTEM +
        (input.locale === 'ar'
          ? '\nاكتب بالفصحى المبسطة أو العامية المصرية، وخاطب القارئ بصيغة محايدة أو مذكرة (تقدر، تحب، طلبت). متستخدمش صيغة المؤنث إلا لو المستخدم كتب بيها.'
          : '\nIf the person writes in English, answer in English; if in Arabic, answer in Arabic, whatever the page language is.') +
        '\nNever claim something does not exist unless a lookup returned nothing. If a lookup returned rows, name them.',

      turns,
      tools: TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters })),
    });

    if (!answer.toolCalls.length) {
      const text = answer.text?.trim();
      if (text) return { text, citations, toolCalls: used, model: `${input.config.provider}:${input.config.model}` };
      throw new Error('the model answered with neither text nor a tool call');
    }

    turns.push({ role: 'assistant', content: answer.text, toolCalls: answer.toolCalls, raw: answer.rawAssistant });

    /* A model that asks for thirty lookups in one turn is a loop waiting to
       happen; five per round is more than any real question needs (review,
       22 Dec 2026). */
    const MAX_CALLS_PER_ROUND = 5;
    if (answer.toolCalls.length > MAX_CALLS_PER_ROUND) {
      logger.warn('assistant_tool_calls_capped', { asked: answer.toolCalls.length, ran: MAX_CALLS_PER_ROUND });
    }
    for (const call of answer.toolCalls.slice(0, MAX_CALLS_PER_ROUND)) {
      const tool = toolByName(call.name);
      used.push(call.name);
      if (!tool) {
        turns.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: 'unknown tool' }) });
        continue;
      }
      if (tool.needsUser && !ctx.userId) {
        turns.push({
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify({ error: 'signed_out', note: 'The person is not signed in, so this cannot be done. Ask them to sign in first.' }),
        });
        continue;
      }
      try {
        const result = await tool.run(call.args, ctx);
        citations.push(...citationIds(result.rows));
        turns.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result) });
      } catch (error) {
        logger.warn('assistant_tool_failed', { tool: call.name, message: (error as Error).message });
        turns.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: 'tool_failed' }) });
      }
    }
  }

  throw new Error('the model kept calling tools without answering');
}
