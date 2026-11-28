import 'server-only';

import { AppError } from '@/core/errors';
import type { ChatMessage, ChatRequest, ChatResult, LLMProvider, ToolCall, Usage, VisionRequest } from './types';

/**
 * Google Gemini through its REST generateContent API, no SDK (D-55). The default is the newest stable Flash-Lite,
 * which has a free tier. On that tier Google may use what guests type to improve its products, so the privacy page
 * says so and the chat asks guests not to type personal details.
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

interface Part {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: unknown };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  inlineData?: { mimeType: string; data: string };
}
interface Content {
  role: 'user' | 'model';
  parts: Part[];
}
interface GenerateResponse {
  candidates?: { content?: Content; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

/** Keeps the JSON Schema keywords Gemini documents; anything else would be refused or ignored. */
const KEEP = new Set(['type', 'title', 'description', 'properties', 'required', 'additionalProperties', 'enum', 'format', 'minimum', 'maximum', 'items', 'prefixItems', 'minItems', 'maxItems']);
export function geminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(geminiSchema);
  if (!s || typeof s !== 'object') return s;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if (!KEEP.has(k)) continue;
    out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([p, x]) => [p, geminiSchema(x)])) : k === 'items' || k === 'prefixItems' ? geminiSchema(v) : v;
  }
  return out;
}

/** Our conversation in Gemini's terms. Within one tool loop the model's own content is replayed unchanged, signatures included. */
export function geminiContents(list: ChatMessage[]): Content[] {
  const names = new Map<string, string>();
  return list.map((m): Content => {
    if (m.role === 'user') return { role: 'user', parts: [{ text: m.content }] };
    if (m.role === 'tool') {
      return {
        role: 'user',
        parts: m.results.map((r) => ({ functionResponse: { ...(r.id.startsWith('call-') ? {} : { id: r.id }), name: names.get(r.id) ?? 'unknown', response: r.isError ? { error: r.content } : { result: r.content } } })),
      };
    }
    for (const c of m.toolCalls ?? []) names.set(c.id, c.name);
    if (m.raw && typeof m.raw === 'object' && Array.isArray((m.raw as Content).parts)) return m.raw as Content;
    return { role: 'model', parts: [{ text: m.content || '…' }] };
  });
}

export function readGemini(res: GenerateResponse): ChatResult {
  const u = res.usageMetadata ?? {};
  // Thinking is billed as output.
  const usage: Usage = { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  const cand = res.candidates?.[0];
  const refused = Boolean(res.promptFeedback?.blockReason) || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(cand?.finishReason ?? '');
  const parts = cand?.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('\n')
    .trim();
  const toolCalls: ToolCall[] = parts.filter((p) => p.functionCall).map((p, i) => ({ id: p.functionCall!.id ?? `call-${i}`, name: p.functionCall!.name, input: p.functionCall!.args ?? {} }));
  return { text, toolCalls, usage, raw: cand?.content, refused };
}

/** Paid list price per million tokens in micro-dollars, for the budget estimate. The free tier is not charged. */
const PRICE: Record<string, [number, number]> = {
  'gemini-3.5-flash-lite': [300_000, 2_500_000],
};

export function geminiProvider(o: { apiKey: string; chatModel?: string; visionModel?: string; fetcher?: typeof fetch }): LLMProvider {
  const chatModel = o.chatModel || GEMINI_DEFAULT_MODEL;
  const visionModel = o.visionModel || GEMINI_DEFAULT_MODEL;
  const call = o.fetcher ?? fetch;

  async function generate(model: string, body: Record<string, unknown>, timeoutMs: number): Promise<GenerateResponse> {
    let res: Response;
    try {
      res = await call(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': o.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new AppError('AI_UNAVAILABLE', 'AI provider did not answer');
    }
    if (res.status === 429) throw new AppError('AI_UNAVAILABLE', 'AI provider is busy or the free daily allowance is used up');
    if (res.status === 401 || res.status === 403) throw new AppError('AI_UNAVAILABLE', 'AI key was refused');
    if (!res.ok) {
      // Google's message names the field it rejected; it never contains the key.
      const why = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? '';
      throw new AppError('AI_UNAVAILABLE', `AI provider error ${res.status}${why ? `: ${why.slice(0, 200)}` : ''}`);
    }
    return (await res.json()) as GenerateResponse;
  }

  return {
    key: 'gemini',
    async chat(req: ChatRequest): Promise<ChatResult> {
      const body: Record<string, unknown> = {
        systemInstruction: { parts: [{ text: `${req.system}\n\n${req.context}` }] },
        contents: geminiContents(req.messages),
        // Thinking counts towards the limit, so leave room above the answer.
        generationConfig: { maxOutputTokens: Math.max(req.maxTokens, 2000), thinkingConfig: { thinkingLevel: 'low' } },
      };
      if (req.tools?.length) body.tools = [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: geminiSchema(t.inputSchema) })) }];
      return readGemini(await generate(chatModel, body, 15_000));
    },

    async vision(req: VisionRequest) {
      const res = await generate(
        visionModel,
        {
          contents: [{ role: 'user', parts: [...req.images.map((i) => ({ inlineData: { mimeType: i.mediaType, data: i.data.toString('base64') } })), { text: req.instruction }] }],
          generationConfig: { maxOutputTokens: 16_000, responseMimeType: 'application/json', responseJsonSchema: geminiSchema(req.jsonSchema), thinkingConfig: { thinkingLevel: 'medium' } },
        },
        180_000,
      );
      const r = readGemini(res);
      if (r.refused) throw new AppError('AI_UNAVAILABLE', 'The AI declined these photos');
      if (res.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw new AppError('AI_UNAVAILABLE', 'The menu is too long for one import; upload fewer pages');
      try {
        return { json: JSON.parse(r.text ?? '') as unknown, usage: r.usage };
      } catch {
        throw new AppError('AI_UNAVAILABLE', 'The AI answer could not be read');
      }
    },

    cost(u: Usage) {
      // An unknown model is costed at the dearest known rate, so a budget is never reached late.
      const [input, output] = PRICE[chatModel] ?? [2_000_000, 12_000_000];
      return Math.round((u.inputTokens * input + u.outputTokens * output) / 1_000_000);
    },
  };
}
