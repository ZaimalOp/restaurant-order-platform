/** Where each Vercel region sits, in Supabase's names. Only the ones near the restaurants. */
const BESIDE: Record<string, string> = { bom1: 'ap-south-1', sin1: 'ap-southeast-1', hnd1: 'ap-northeast-1', fra1: 'eu-central-1' };

/** What is wrong with a pasted Supabase database address, or null. Never repeats the address: it holds the password. */
export function addressProblem(address: string, want: { port: string; projectUrl: string; siteRegion: string }): string | null {
  if (/:\[[^\]]*\]@/.test(address)) return 'still has square brackets where the database password goes; replace the brackets and everything in them with the password';
  if (!URL.canParse(address)) return 'is not a valid address. If the password has symbols, make a new one with letters and digits only';
  const at = new URL(address);
  if (at.hostname === '127.0.0.1' || at.hostname === 'localhost') return 'is the local database';
  if (at.port !== want.port) return `should be the address with port ${want.port}`;
  const project = URL.canParse(want.projectUrl) ? new URL(want.projectUrl).hostname.split('.')[0] : '';
  const owner = decodeURIComponent(at.username).split('.')[1];
  if (project && owner && owner !== project) return 'belongs to a different Supabase project than NEXT_PUBLIC_SUPABASE_URL';
  const region = /aws-\d+-([a-z0-9-]+)\.pooler\./.exec(at.hostname)?.[1];
  const beside = BESIDE[want.siteRegion];
  if (region && beside && region !== beside) return `is in ${region}, but the site runs beside ${beside}; make the Supabase project there, or every page will be slow`;
  return null;
}

const ADDRESS = /^(postgres(?:ql)?:\/\/[^:@]+):(.*)@([^@]+)$/;

/** The password somebody pasted into an address, with stray square brackets removed; null when it is only Supabase's placeholder. */
export function passwordIn(address: string): string | null {
  const raw = ADDRESS.exec(address.trim())?.[2]?.replace(/^\[(.*)\]$/, '$1') ?? '';
  if (!raw || /your.*password/i.test(raw)) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The same address with this password, safely written. */
export function withPassword(address: string, password: string): string {
  return address.trim().replace(ADDRESS, (_, owner: string, __, rest: string) => `${owner}:${encodeURIComponent(password)}@${rest}`);
}
