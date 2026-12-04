// Fetching arbitrary URLs found in READMEs: block private/internal targets (SSRF),
// follow redirects manually so every hop is checked, and cap time and body size.
import dns from 'node:dns/promises';
import net from 'node:net';

const USER_AGENT =
  'Mozilla/5.0 (compatible; RepoFinder/1.0; +https://github.com/) AppleWebKit/537.36 (KHTML, like Gecko)';

const PRIVATE_V4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function v4ToInt(ip) {
  return ip.split('.').reduce((acc, octet) => ((acc << 8) + Number(octet)) >>> 0, 0);
}

function isPrivateV4(ip) {
  const n = v4ToInt(ip);
  return PRIVATE_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) === (v4ToInt(base) & mask);
  });
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateV4(ip);
  const l = ip.toLowerCase();
  if (l === '::' || l === '::1') return true;
  const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  if (l.startsWith('::ffff:')) return true; // hex-form mapped addresses: just refuse
  return /^(fc|fd|fe[89ab])/.test(l);
}

export async function assertPublicUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol');
  if (url.username || url.password) throw new Error('Credentials in URL not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Blocked host');
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Blocked address');
  return url;
}

async function readLimited(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    out += decoder.decode(value, { stream: true });
    if (size >= maxBytes) {
      reader.cancel().catch(() => {});
      break;
    }
  }
  return out;
}

const KEEP_HEADERS = [
  'server',
  'x-powered-by',
  'x-vercel-id',
  'x-nf-request-id',
  'cf-ray',
  'fly-request-id',
  'x-render-origin-server',
  'via',
  'x-github-request-id',
  'x-amz-cf-id',
  'x-served-by',
  'x-railway-edge',
];

/**
 * GET a public URL. Never throws; returns { ok:false, error } on failure.
 * `ok` means "got an HTTP response", not "status 2xx".
 */
export async function safeFetch(startUrl, { timeoutMs = 7000, maxBytes = 1_500_000, textOnly = true } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let url = startUrl;
  const redirects = [];
  try {
    for (let hop = 0; hop < 6; hop++) {
      await assertPublicUrl(url);
      const res = await fetch(url, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/javascript;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.8',
        },
      });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        res.body?.cancel().catch(() => {});
        redirects.push(url);
        url = new URL(location, url).href;
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const isText = !textOnly || contentType === '' || /text|html|xml|javascript|json/.test(contentType);
      const body = isText ? await readLimited(res, maxBytes) : '';
      if (!isText) res.body?.cancel().catch(() => {});
      const headers = {};
      for (const h of KEEP_HEADERS) {
        const v = res.headers.get(h);
        if (v) headers[h] = v;
      }
      return { ok: true, status: res.status, finalUrl: url, redirects, contentType, body, headers };
    }
    return { ok: false, error: 'Too many redirects', finalUrl: url };
  } catch (err) {
    const msg = err.name === 'AbortError' ? 'Timed out' : err.cause?.code || err.message;
    return { ok: false, error: msg, finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}
