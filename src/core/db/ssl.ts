/**
 * Anything that is not on this machine is reached over an encrypted connection, whatever the address says.
 * Supabase signs its database certificates with its own authority, so this encrypts without checking the chain (SECURITY_NOTES).
 */
export function sslFor(url: string): 'require' | false {
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? false : 'require';
}
