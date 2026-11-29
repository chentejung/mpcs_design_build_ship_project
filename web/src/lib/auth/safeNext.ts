/**
 * Where to send someone after an email link: only a path on this site, else the home page.
 * Browsers treat "\" like "/", so "/\evil.example" would leave the site; backslashes are refused,
 * and the result must resolve to this origin.
 */
export function safeNext(next: string | null, origin: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /\\|%5c/i.test(next)) return "/";
  try {
    const url = new URL(next, origin);
    return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}
