import 'server-only';
import { env } from '@/core/env';
import { log } from '@/core/logging';
import { anthropicProvider } from './anthropic';
import { geminiProvider } from './gemini';
import { mockLLM } from './mock';
import type { LLMProvider } from './types';

let override: LLMProvider | undefined;
/** Tests only. */
export function setLLM(p: LLMProvider | undefined): void {
  override = p;
}

let cached: { key: string; provider: LLMProvider } | undefined;

/** Selected by AI_PROVIDER. Anything unknown or without a key falls back to the mock, loudly. */
export function llm(): LLMProvider {
  if (override) return override;
  const e = env();
  const key = `${e.AI_PROVIDER}:${e.AI_API_KEY ? 'k' : ''}:${e.AI_MODEL_CHAT ?? ''}`;
  if (cached?.key === key) return cached.provider;
  let provider = mockLLM;
  if (e.AI_PROVIDER === 'anthropic' && e.AI_API_KEY) provider = anthropicProvider({ apiKey: e.AI_API_KEY, chatModel: e.AI_MODEL_CHAT, visionModel: e.AI_MODEL_VISION });
  else if (e.AI_PROVIDER === 'gemini' && e.AI_API_KEY) provider = geminiProvider({ apiKey: e.AI_API_KEY, chatModel: e.AI_MODEL_CHAT, visionModel: e.AI_MODEL_VISION });
  else if (e.AI_PROVIDER !== 'mock') log.error('AI provider is not usable; using the mock assistant', { provider: e.AI_PROVIDER, has_credentials: Boolean(e.AI_API_KEY) });
  cached = { key, provider };
  return provider;
}
