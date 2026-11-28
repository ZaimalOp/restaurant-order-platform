import 'server-only';
import Anthropic from '@anthropic-ai/sdk';

import { AppError } from '@/core/errors';
import type { ChatMessage, ChatRequest, ChatResult, LLMProvider, ToolCall, Usage, VisionRequest } from './types';

/**
 * Claude through the official SDK. Sampling settings are not sent (current models reject them); effort keeps
 * menu answers quick. The default is Claude Haiku 5.5, the cheapest current model (D-54). Server-side fallbacks
 * are asked for only on models that have them: Haiku 5.5 rejects the option.
 */
export const DEFAULT_MODEL = 'claude-haiku-5-5';
export function fallbackOptions(model: string): { betas?: string[]; fallbacks?: 'default' } {
  return model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}
type Block = Anthropic.Beta.BetaContentBlockParam;

function toMessages(list: ChatMessage[]): Anthropic.Beta.BetaMessageParam[] {
  return list.map((m): Anthropic.Beta.BetaMessageParam => {
    if (m.role === 'user') return { role: 'user', content: m.content };
    if (m.role === 'tool') return { role: 'user', content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError })) };
    // Within one tool loop the original blocks are replayed unchanged.
    if (m.raw) return { role: 'assistant', content: m.raw as Block[] };
    return { role: 'assistant', content: m.content || '…' };
  });
}

const usageOf = (u: Anthropic.Beta.BetaUsage): Usage => ({
  inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
  outputTokens: u.output_tokens,
});

function explain(e: unknown): never {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AppError('AI_UNAVAILABLE', 'AI key was refused');
  if (e instanceof Anthropic.RateLimitError) throw new AppError('AI_UNAVAILABLE', 'AI provider is busy');
  if (e instanceof Anthropic.APIConnectionError) throw new AppError('AI_UNAVAILABLE', 'AI provider did not answer');
  if (e instanceof Anthropic.APIError) throw new AppError('AI_UNAVAILABLE', `AI provider error ${e.status}`);
  throw e;
}

/** Prices per million tokens in micro-dollars, first-party list price; used only for the cost estimate. */
const PRICE: Record<string, [number, number]> = {
  'claude-opus-5-5': [4_000_000, 20_000_000],
  'claude-sonnet-5-5': [2_000_000, 10_000_000],
  'claude-haiku-5-5': [100_000, 500_000],
};

export function anthropicProvider(o: { apiKey: string; chatModel?: string; visionModel?: string }): LLMProvider {
  const chatModel = o.chatModel || DEFAULT_MODEL;
  const visionModel = o.visionModel || DEFAULT_MODEL;
  // 12 s and one retry, then the caller falls back to chips (§13.6).
  const client = new Anthropic({ apiKey: o.apiKey, timeout: 12_000, maxRetries: 1 });

  return {
    key: 'anthropic',
    async chat(req: ChatRequest): Promise<ChatResult> {
      try {
        const res = await client.beta.messages.create({
          model: chatModel,
          // Room for adaptive thinking as well as the answer.
          max_tokens: Math.max(req.maxTokens, 2000),
          ...fallbackOptions(chatModel),
          output_config: { effort: 'low' },
          system: [
            { type: 'text', text: req.system },
            // Stable per branch and menu version: cached by prefix.
            { type: 'text', text: req.context, cache_control: { type: 'ephemeral' } },
          ],
          tools: req.tools?.map((t) => ({ name: t.name, description: t.description, input_schema: { ...t.inputSchema, type: 'object' as const }, strict: true })),
          messages: toMessages(req.messages),
        });
        const text = res.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        const toolCalls: ToolCall[] = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }));
        return { text, toolCalls, usage: usageOf(res.usage), raw: res.content, refused: res.stop_reason === 'refusal' };
      } catch (e) {
        return explain(e);
      }
    },

    async vision(req: VisionRequest) {
      try {
        const res = await client.beta.messages.create(
          {
            model: visionModel,
            max_tokens: 16_000,
            ...fallbackOptions(visionModel),
            output_config: { effort: 'medium', format: { type: 'json_schema', schema: req.jsonSchema } },
            messages: [
              {
                role: 'user',
                content: [
                  ...req.images.map((i): Block =>
                    i.mediaType === 'application/pdf'
                      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: i.data.toString('base64') } }
                      : { type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data.toString('base64') } },
                  ),
                  { type: 'text', text: req.instruction },
                ],
              },
            ],
          },
          // Reading several photos takes longer than a chat answer; this runs as a background job.
          { timeout: 180_000 },
        );
        if (res.stop_reason === 'refusal') throw new AppError('AI_UNAVAILABLE', 'The AI declined these photos');
        if (res.stop_reason === 'max_tokens') throw new AppError('AI_UNAVAILABLE', 'The menu is too long for one import; upload fewer pages');
        const text = res.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text ?? '';
        return { json: JSON.parse(text) as unknown, usage: usageOf(res.usage) };
      } catch (e) {
        if (e instanceof AppError) throw e;
        if (e instanceof SyntaxError) throw new AppError('AI_UNAVAILABLE', 'The AI answer could not be read');
        return explain(e);
      }
    },

    cost(u: Usage) {
      // An unknown model is costed as the dearest one, so a limit is never reached late.
      const [input, output] = PRICE[chatModel] ?? PRICE['claude-opus-5-5'];
      return Math.round((u.inputTokens * input + u.outputTokens * output) / 1_000_000);
    },
  };
}
