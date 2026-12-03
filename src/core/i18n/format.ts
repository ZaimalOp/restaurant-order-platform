/**
 * The ICU forms our messages use, for code that runs without React (background jobs, D-71):
 * `{name}`, `{x, select, a {…} other {…}}` and `{n, plural, =0 {…} one {…} other {…}}` with `#` for the number. Nested placeholders inside a
 * plural branch are filled too. Anything else is left as written.
 */
export function formatMessage(template: string, values: Record<string, string | number>, locale: string): string {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const open = template.indexOf('{', i);
    if (open < 0) {
      out += template.slice(i);
      break;
    }
    out += template.slice(i, open);
    const close = matching(template, open);
    if (close < 0) {
      out += template.slice(open);
      break;
    }
    out += placeholder(template.slice(open + 1, close), values, locale);
    i = close + 1;
  }
  return out;
}

function matching(s: string, open: number): number {
  let depth = 0;
  for (let k = open; k < s.length; k++) {
    if (s[k] === '{') depth++;
    else if (s[k] === '}' && --depth === 0) return k;
  }
  return -1;
}

function placeholder(body: string, values: Record<string, string | number>, locale: string): string {
  const comma = body.indexOf(',');
  const name = (comma < 0 ? body : body.slice(0, comma)).trim();
  const value = values[name];
  if (comma < 0) return value === undefined ? `{${body}}` : String(value);
  const rest = body.slice(comma + 1);
  const kind = rest.slice(0, rest.indexOf(',')).trim();
  if (kind !== 'plural' && kind !== 'select') return `{${body}}`;
  const n = Number(value ?? 0);
  const branches = new Map<string, string>();
  let k = rest.indexOf(',') + 1;
  while (k < rest.length) {
    const open = rest.indexOf('{', k);
    if (open < 0) break;
    const key = rest.slice(k, open).trim();
    const close = matching(rest, open);
    if (close < 0) break;
    branches.set(key, rest.slice(open + 1, close));
    k = close + 1;
  }
  if (kind === 'select') return formatMessage(branches.get(String(value ?? '')) ?? branches.get('other') ?? '', values, locale);
  const chosen =
    branches.get(`=${n}`) ?? branches.get(new Intl.PluralRules(locale).select(n)) ?? branches.get('other') ?? '';
  return formatMessage(chosen.replace(/#/g, n.toLocaleString(locale === 'ur' ? 'en-PK' : locale)), values, locale);
}
