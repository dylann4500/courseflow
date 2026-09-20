import dns from 'node:dns/promises';
import net from 'node:net';

export type Resolver = (hostname: string) => Promise<{ address: string }[]>;
export const resolveAddresses: Resolver = hostname => dns.lookup(hostname, { all: true });

// Loopback, private, link-local, carrier-grade NAT, multicast, reserved, and
// NAT64 ranges. BlockList also matches IPv4-mapped IPv6 forms (::ffff:127.0.0.1).
const blocked = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) {
  blocked.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  blocked.addSubnet(address, prefix, 'ipv6');
}

export function privateAddress(address: string) {
  try {
    if (net.isIPv4(address)) return blocked.check(address, 'ipv4');
    if (net.isIPv6(address)) return blocked.check(address, 'ipv6');
  } catch { /* Unparseable addresses are treated as private. */ }
  return true;
}

export async function safePublicUrl(value: string, resolver: Resolver = resolveAddresses) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Course websites must be public HTTPS pages.');
  if (/^(?:localhost|.*\.(?:local|internal|localhost))$/i.test(url.hostname)) throw new Error('Choose a public course website.');
  const addresses = await resolver(url.hostname.replace(/^\[(.*)\]$/, '$1'));
  if (!addresses.length || addresses.some(item => privateAddress(item.address))) throw new Error('Choose a public course website.');
  return url;
}

async function readLimited(response: Response, maxBytes: number) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw new Error('The source page is too large.');
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally { await reader.cancel(); }
  return text + decoder.decode();
}

type PublicPageOptions = {
  maxBytes: number; timeoutMs: number; userAgent: string; requireHtml?: boolean;
  fetcher?: typeof fetch; resolver?: Resolver;
};

// Fetch a user-influenced URL from the server. Every redirect hop is re-validated,
// so a public page cannot bounce the request to an internal or plain-HTTP address.
export async function fetchPublicPage(value: string, { maxBytes, timeoutMs, userAgent, requireHtml = false, fetcher = fetch, resolver = resolveAddresses }: PublicPageOptions) {
  let url = await safePublicUrl(value, resolver);
  for (let redirects = 0; redirects < 4; redirects += 1) {
    const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': userAgent } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) throw new Error('Course website returned an invalid redirect.');
      url = await safePublicUrl(new URL(location, url).toString(), resolver);
      continue;
    }
    try {
      if (!response.ok) throw new Error(`Source returned ${response.status}.`);
      if (requireHtml && !(response.headers.get('content-type') ?? '').includes('text/html')) throw new Error('The candidate source is not an HTML page.');
      if (Number(response.headers.get('content-length') ?? 0) > maxBytes) throw new Error('The source page is too large.');
    } catch (error) { await response.body?.cancel(); throw error; }
    return { html: await readLimited(response, maxBytes), url: url.toString() };
  }
  throw new Error('The course website redirected too many times.');
}
