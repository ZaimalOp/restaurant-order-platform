export * from './client';
export * from './service';
export { setLLM } from './providers';
export type { ChatRequest, ChatResult, LLMProvider } from './providers/types';
export { menuContext, systemPrompt, detectScript, pricesAreGrounded, type Grounding } from './domain/grounding';
export { mockAnswer, mockLLM } from './providers/mock';
