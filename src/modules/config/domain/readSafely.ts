import { z } from 'zod';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads whatever is stored. Every missing or invalid field falls back to its own default,
 * so one bad value never costs a restaurant the rest of its settings (§9, §3.2 failure isolation).
 */
export function readSafely<T>(schema: z.ZodType<T>, defaults: T, raw: unknown): { value: T; problems: string[] } {
  const problems: string[] = [];
  const walk = (s: z.ZodType, d: unknown, value: unknown, path: string): unknown => {
    if (s instanceof z.ZodObject && isObject(d)) {
      if (value !== undefined && !isObject(value)) problems.push(path || 'root');
      const source = isObject(value) ? value : {};
      return Object.fromEntries(Object.keys(d).map((k) => [k, walk((s.shape as Record<string, z.ZodType>)[k], d[k], source[k], path ? `${path}.${k}` : k)]));
    }
    if (value === undefined) return structuredClone(d);
    const parsed = s.safeParse(value);
    if (parsed.success) return parsed.data;
    problems.push(path);
    return structuredClone(d);
  };
  return { value: walk(schema, defaults, raw, '') as T, problems };
}
