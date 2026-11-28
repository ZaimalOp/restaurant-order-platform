import { describe, expect, it } from 'vitest';

import { GEMINI_DEFAULT_MODEL, geminiContents, geminiProvider, geminiSchema, readGemini } from '@/modules/ai/providers/gemini';

describe('Gemini adapter', () => {
  it('defaults to the free Flash-Lite model', () => {
    expect(GEMINI_DEFAULT_MODEL).toBe('gemini-3.5-flash-lite');
  });

  it('keeps only schema words Gemini knows', () => {
    const s = geminiSchema({ type: 'object', $schema: 'x', properties: { a: { type: ['string', 'null'], pattern: '^x', maxLength: 3 }, b: { type: 'array', items: { type: 'string', minLength: 1 }, maxItems: 5 } }, required: ['a'], additionalProperties: false });
    expect(s).toEqual({ type: 'object', properties: { a: { type: ['string', 'null'] }, b: { type: 'array', items: { type: 'string' }, maxItems: 5 } }, required: ['a'], additionalProperties: false });
  });

  it('replays the model turn unchanged and names each tool result', () => {
    const raw = { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'search_menu', args: { query: 'chai' } }, thoughtSignature: 'sig' }] };
    const out = geminiContents([
      { role: 'user', content: 'kuch chai?' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'search_menu', input: { query: 'chai' } }], raw },
      { role: 'tool', results: [{ id: 'c1', content: 'Karak Chai Rs 240' }] },
    ]);
    expect(out[0]).toEqual({ role: 'user', parts: [{ text: 'kuch chai?' }] });
    expect(out[1]).toBe(raw);
    expect(out[2]).toEqual({ role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'search_menu', response: { result: 'Karak Chai Rs 240' } } }] });
  });

  it('reads text, tool calls, thinking and blocks from a response', () => {
    const r = readGemini({
      candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'thinking…', thought: true }, { text: 'Try the karak.' }, { functionCall: { id: 'x', name: 'show_items', args: { itemIds: ['1'] } } }] } }],
      usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 40, thoughtsTokenCount: 60 },
    });
    expect(r.text).toBe('Try the karak.');
    expect(r.toolCalls).toEqual([{ id: 'x', name: 'show_items', input: { itemIds: ['1'] } }]);
    expect(r.usage).toEqual({ inputTokens: 900, outputTokens: 100 });
    expect(r.refused).toBe(false);
    expect(readGemini({ promptFeedback: { blockReason: 'SAFETY' } }).refused).toBe(true);
  });

  it('sends the key in a header and turns a used-up free allowance into a quiet fallback', async () => {
    const seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const ok = geminiProvider({
      apiKey: 'test-key',
      fetcher: (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
        return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Hello' }] } }] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const r = await ok.chat({ system: 'S', context: 'M', messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 't', description: 'd', inputSchema: { type: 'object', properties: {} } }], maxTokens: 700, temperature: 0.2, grounding: {} as never });
    expect(r.text).toBe('Hello');
    expect(seen[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(seen[0].url).not.toContain('test-key');
    expect(seen[0].headers['x-goog-api-key']).toBe('test-key');
    expect(seen[0].body).toMatchObject({ systemInstruction: { parts: [{ text: 'S\n\nM' }] }, tools: [{ functionDeclarations: [{ name: 't' }] }] });

    const busy = geminiProvider({ apiKey: 'k', fetcher: (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch });
    await expect(busy.chat({ system: '', context: '', messages: [{ role: 'user', content: 'x' }], maxTokens: 10, temperature: 0, grounding: {} as never })).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });
});
