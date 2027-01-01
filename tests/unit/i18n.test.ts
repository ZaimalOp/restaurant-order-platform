import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FLAG_KEYS } from '@/core/flags/keys';
import { NAMESPACES } from '@/core/i18n/messages';

type Tree = { [k: string]: string | string[] | Tree };
const read = (locale: string, ns: string): Tree => JSON.parse(readFileSync(path.join('messages', locale, `${ns}.json`), 'utf8')) as Tree;

function leaves(t: Tree, at = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(t)) {
    const key = at ? `${at}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else if (Array.isArray(v)) out.set(`${key}[${v.length}]`, v.join(' '));
    else for (const [a, b] of leaves(v, key)) out.set(a, b);
  }
  return out;
}
/** Argument names inside ICU text. An argument opens at odd brace depth; a plural branch at even depth. */
function args(text: string): string[] {
  const found = new Set<string>();
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{' && ++depth % 2 === 1) found.add(/^\s*([a-zA-Z]\w*)/.exec(text.slice(i + 1))?.[1] ?? '?');
    else if (text[i] === '}') depth--;
  }
  return [...found].sort();
}

describe('translations', () => {
  it('every namespace has a file in both languages, and nothing extra', () => {
    for (const l of ['en', 'ur']) expect(readdirSync(path.join('messages', l)).sort()).toEqual([...NAMESPACES].map((n) => `${n}.json`).sort());
  });

  for (const ns of NAMESPACES) {
    it(`${ns}: same keys, same arguments, nothing empty`, () => {
      const en = leaves(read('en', ns));
      const ur = leaves(read('ur', ns));
      expect([...ur.keys()].sort()).toEqual([...en.keys()].sort());
      for (const [k, v] of en) {
        expect(v.trim(), `en ${ns}.${k}`).not.toBe('');
        expect(ur.get(k)!.trim(), `ur ${ns}.${k}`).not.toBe('');
        expect(args(ur.get(k)!), `${ns}.${k}`).toEqual(args(v));
      }
    });
  }

  it('every feature has a name on the plan and Features screens', () => {
    for (const lang of ['en', 'ur']) {
      const names = (JSON.parse(readFileSync(path.join(process.cwd(), 'messages', lang, 'admin.json'), 'utf8')) as { org: { flag: Record<string, string> } }).org.flag;
      expect(FLAG_KEYS.filter((k) => !names[k.replaceAll('.', '_')]), lang).toEqual([]);
    }
  });

  it('the product name is never written into text', () => {
    for (const l of ['en', 'ur']) for (const ns of NAMESPACES) expect(JSON.stringify(read(l, ns))).not.toMatch(/TableFlow|QRServing/i);
  });
});
