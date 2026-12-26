/**
 * One assistant, three hosts.
 *
 * The model is chosen by environment: Gemini through its own endpoint, or any
 * OpenAI-compatible endpoint (Groq, OpenRouter). The rest of the assistant does
 * not know which one answered, and a provider that fails is a provider the
 * caller falls back from — never an error the student sees.
 */

export type ToolCall = { id: string; name: string; args: Record<string, unknown> };

export type Turn =
  | { role: 'user'; content: string }
  /** `raw` is the provider's own content, kept exactly as it arrived. Gemini
   *  signs a function call with a thoughtSignature and refuses the next round
   *  without it, so an assistant turn is replayed verbatim, never rebuilt. */
  | { role: 'assistant'; content: string | null; toolCalls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export type ModelAnswer = { text: string | null; toolCalls: ToolCall[]; raw: unknown; rawAssistant: unknown };

export type ProviderConfig = {
  provider: 'gemini' | 'groq' | 'openrouter';
  apiKey: string;
  model: string;
};

const DEFAULT_MODELS: Record<ProviderConfig['provider'], string> = {
  gemini: 'gemini-2.0-flash',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
};

export function providerFromEnv(env: Record<string, string | undefined>): ProviderConfig | null {
  /* The key may arrive under the platform's own name or the provider's usual
     one; a key that exists is the contract, not its spelling. */
  const apiKey =
    env.AI_API_KEY?.trim() ||
    env.GEMINI_API_KEY?.trim() ||
    env.GOOGLE_API_KEY?.trim() ||
    env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!apiKey) return null;
  const provider = (env.AI_PROVIDER?.trim().toLowerCase() || 'gemini') as ProviderConfig['provider'];
  if (!['gemini', 'groq', 'openrouter'].includes(provider)) return null;
  const model = env.AI_MODEL?.trim() || DEFAULT_MODELS[provider];
  return { provider, apiKey, model };
}

type Call = {
  system: string;
  turns: Turn[];
  tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
  timeoutMs?: number;
};

async function post(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      /* 429 is the free tier running out for the day: the caller must fall back,
         not show the student a quota message. */
      throw new Error(`provider ${response.status}: ${text.slice(0, 200)}`);
    }
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ gemini */

type GeminiPart = {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
};

function geminiContents(turns: Turn[]): Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> {
  const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];
  for (const turn of turns) {
    if (turn.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: turn.content }] });
    } else if (turn.role === 'assistant') {
      const native = turn.raw as { parts?: GeminiPart[] } | undefined;
      if (native?.parts?.length) {
        /* Replayed as it arrived: thoughtSignature included. */
        contents.push({ role: 'model', parts: native.parts });
        continue;
      }
      const parts: GeminiPart[] = [];
      if (turn.content) parts.push({ text: turn.content });
      for (const call of turn.toolCalls) parts.push({ functionCall: { name: call.name, args: call.args } });
      if (parts.length) contents.push({ role: 'model', parts });
    } else {
      /* The native shape: Gemini matches a functionResponse to the call by name,
         which is what keeps the round trip valid. */
      let response: Record<string, unknown> = { result: turn.content };
      try {
        const parsed = JSON.parse(turn.content) as unknown;
        response = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { result: parsed };
      } catch {
        response = { result: turn.content };
      }
      contents.push({ role: 'user', parts: [{ functionResponse: { name: turn.name, response } }] });
    }
  }
  return contents;
}

/**
 * A model name that the account does not serve answers 404, and the assistant
 * then fell back to the catalogue for ever without saying why. The configured
 * name is tried first, then the models every key serves, so one wrong string in
 * an environment variable cannot switch the model off (owner, 25 Dec 2026).
 */
const GEMINI_FALLBACKS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.0-flash-lite'];

async function callGemini(config: ProviderConfig, call: Call): Promise<ModelAnswer> {
  const models = [config.model, ...GEMINI_FALLBACKS.filter((model) => model !== config.model)];
  let lastError: unknown = null;
  for (const model of models) {
    try {
      return await callGeminiWith(config, call, model);
    } catch (error) {
      lastError = error;
      /* A missing model is worth trying the next one; a bad key or a quota is
         not, and retrying three times only makes the person wait. */
      if (!/404|not found|not supported/i.test(error instanceof Error ? error.message : String(error))) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('gemini unavailable');
}

async function callGeminiWith(config: ProviderConfig, call: Call, model: string): Promise<ModelAnswer> {
  /* The key travels in a header, not in the URL: a query string ends up in logs
     and in every proxy between here and Google. */
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    system_instruction: { parts: [{ text: call.system }] },
    contents: geminiContents(call.turns),
    ...(call.tools.length
      ? { tools: [{ functionDeclarations: call.tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })) }] }
      : {}),
    generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
  };
  const raw = (await post(url, body, { 'x-goog-api-key': config.apiKey }, call.timeoutMs ?? 12_000)) as {
    candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
  };
  const content = raw.candidates?.[0]?.content;
  const parts = content?.parts ?? [];
  const text = parts.map((part) => part.text ?? '').join('').trim() || null;
  const toolCalls: ToolCall[] = parts
    .filter((part) => part.functionCall)
    .map((part, index) => ({ id: `gemini-${index}-${part.functionCall!.name}`, name: part.functionCall!.name, args: part.functionCall!.args ?? {} }));
  /* The parts go back to the loop untouched: Gemini puts a thoughtSignature on
     each function call and rejects the next round without it. */
  return { text, toolCalls, raw, rawAssistant: content ?? null };
}

/* --------------------------------------------------- OpenAI-compatible hosts */

type OpenAiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
  | { role: 'tool'; tool_call_id: string; content: string };

function openAiMessages(system: string, turns: Turn[]): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [{ role: 'system', content: system }];
  for (const turn of turns) {
    if (turn.role === 'user') messages.push({ role: 'user', content: turn.content });
    else if (turn.role === 'assistant') {
      messages.push({
        role: 'assistant',
        content: turn.content,
        ...(turn.toolCalls.length
          ? { tool_calls: turn.toolCalls.map((call) => ({ id: call.id, type: 'function' as const, function: { name: call.name, arguments: JSON.stringify(call.args) } })) }
          : {}),
      });
    } else messages.push({ role: 'tool', tool_call_id: turn.toolCallId, content: turn.content });
  }
  return messages;
}

async function callOpenAiCompatible(config: ProviderConfig, call: Call): Promise<ModelAnswer> {
  const url = config.provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
  const body = {
    model: config.model,
    messages: openAiMessages(call.system, call.turns),
    ...(call.tools.length
      ? { tools: call.tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })), tool_choice: 'auto' }
      : {}),
    temperature: 0.2,
    max_tokens: 700,
  };
  const raw = (await post(url, body, { authorization: `Bearer ${config.apiKey}` }, call.timeoutMs ?? 12_000)) as {
    choices?: Array<{ message?: { content?: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }>;
  };
  const message = raw.choices?.[0]?.message;
  const toolCalls: ToolCall[] = (message?.tool_calls ?? []).map((entry) => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(entry.function.arguments || '{}') as Record<string, unknown>;
    } catch {
      args = {};
    }
    return { id: entry.id, name: entry.function.name, args };
  });
  return { text: message?.content?.trim() || null, toolCalls, raw, rawAssistant: message ?? null };
}

export async function callModel(config: ProviderConfig, call: Call): Promise<ModelAnswer> {
  return config.provider === 'gemini' ? callGemini(config, call) : callOpenAiCompatible(config, call);
}
