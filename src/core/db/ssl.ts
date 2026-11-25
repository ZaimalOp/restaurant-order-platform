/**
 * Anything that is not on this machine is reached over an encrypted connection, whatever the address says.
 * Supabase signs its database certificates with its own authority, so this encrypts without checking the chain (SECURITY_NOTES).
 */
/**
 * The address as pasted into a hosting dashboard: spaces, quotes, the variable's own name and square brackets around the
 * password are all common slips. They are removed; the password itself is never logged.
 */
export function cleanDatabaseUrl(raw: string): string {
  let url = raw.trim().replace(/^DATABASE_URL\s*=\s*/, '').replace(/^(['"])(.*)\1$/, '$2').trim();
  const m = /^(postgres(?:ql)?:\/\/[^:@\s]+):(.*)@([^@\s]+)$/.exec(url);
  if (m) {
    const pw = m[2].replace(/^\[(.*)\]$/, '$1');
    let plain = pw;
    try {
      plain = decodeURIComponent(pw);
    } catch {
      // Not escaped yet.
    }
    url = `${m[1]}:${encodeURIComponent(plain)}@${m[3]}`;
  }
  return url;
}

export function sslFor(url: string): 'require' | false {
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? false : 'require';
}
