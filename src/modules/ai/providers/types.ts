import type { Grounding } from '../domain/grounding';

/** Provider adapter (§13.6). Any model vendor can sit behind it. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
}
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}
export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: { id: string; content: string; isError?: boolean }[] };

export interface ChatRequest {
  system: string;
  /** Large stable text (the menu) that providers may cache. */
  context: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  maxTokens: number;
  /** A hint; providers whose models reject sampling settings ignore it. */
  temperature: number;
  cacheKey?: string;
  /** Structured grounding for the mock provider. Real providers see only `system` and `context`. */
  grounding: Grounding;
}
export interface ChatResult {
  text?: string;
  toolCalls?: ToolCall[];
  usage: Usage;
  /** Opaque provider content to replay within one tool loop. */
  raw?: unknown;
  refused?: boolean;
}
export interface ImageInput {
  data: Buffer;
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
}
export interface VisionRequest {
  images: ImageInput[];
  instruction: string;
  jsonSchema: Record<string, unknown>;
}
export interface LLMProvider {
  key: string;
  chat(req: ChatRequest): Promise<ChatResult>;
  vision?(req: VisionRequest): Promise<{ json: unknown; usage: Usage }>;
  transcribe?(audio: { data: Buffer; mediaType: string }, locale: string): Promise<{ text: string; usage: Usage }>;
  /** Estimated cost in millionths of a US dollar. */
  cost(u: Usage): number;
}
