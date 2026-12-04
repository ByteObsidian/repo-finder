// Pull candidate live-site URLs out of repo metadata + README, and parse fetched HTML.

const DEPLOY_HOST_SUFFIXES = [
  'vercel.app', 'netlify.app', 'netlify.com', 'github.io', 'gitlab.io', 'pages.dev', 'workers.dev',
  'herokuapp.com', 'onrender.com', 'railway.app', 'fly.dev', 'firebaseapp.com', 'web.app',
  'surge.sh', 'glitch.me', 'replit.app', 'repl.co', 'azurewebsites.net', 'azurestaticapps.net',
  'amplifyapp.com', 'streamlit.app', 'deno.dev', 'koyeb.app', 'cyclic.app', 'pythonanywhere.com',
  'appspot.com', 'web.app', 'codeberg.page', 'neocities.org', 'tiiny.site', 'onrender.app',
];

// Hosts that are never "the project's own live site".
const IGNORE_HOSTS = [
  'github.com', 'githubusercontent.com', 'github.dev', 'githubassets.com', 'shields.io', 'badgen.net',
  'badge.fury.io', 'vercel.com', 'app.netlify.com', 'api.netlify.com', 'heroku.com', 'render.com',
  'railway.app', 'npmjs.com', 'npmjs.org', 'pypi.org', 'youtube.com', 'youtu.be', 'twitter.com', 'x.com',
  'linkedin.com', 'medium.com', 'dev.to', 'discord.gg', 'discord.com', 'codecov.io', 'travis-ci.org',
  'travis-ci.com', 'circleci.com', 'wikipedia.org', 'stackoverflow.com', 'google.com', 'googleapis.com',
  'gstatic.com', 'cloudflare.com', 'readthedocs.io', 'readthedocs.org', 'mozilla.org', 'w3.org',
  'apache.org', 'opensource.org', 'creativecommons.org', 'choosealicense.com', 'buymeacoffee.com',
  'ko-fi.com', 'patreon.com', 'paypal.me', 'gitter.im', 'giphy.com', 'imgur.com', 'unsplash.com',
  'nodejs.org', 'python.org', 'reactjs.org', 'react.dev', 'nextjs.org', 'tailwindcss.com', 'vitejs.dev',
  'vuejs.org', 'angular.io', 'getbootstrap.com', 'expo.dev', 'figma.com', 'notion.so', 'gitpod.io',
  'codesandbox.io', 'stackblitz.com', 'colab.research.google.com', 'kaggle.com', 'docker.com',
  'hub.docker.com', 'microsoft.com', 'apple.com', 'amazon.com', 'aws.amazon.com', 'jsdelivr.net',
  'unpkg.com', 'cdnjs.cloudflare.com', 'skillicons.dev', 'simpleicons.org', 'readme-typing-svg.demolab.com',
  'komarev.com', 'forthebadge.com', 'img.icons8.com', 'icons8.com', 'devicon.dev', 'licensebuttons.net',
  'android.com', 'apple.com', 'f-droid.org', 'microsoft.com', 'visualstudio.com', 'mozilla.net',
  'chromewebstore.google.com', 'flutter.dev', 'pub.dev', 'kotlinlang.org', 'swift.org', 'dart.dev',
  'golang.org', 'go.dev', 'rust-lang.org', 'crates.io', 'rubygems.org', 'packagist.org', 'nuget.org',
  'mvnrepository.com', 'jitpack.io', 'gradle.org', 'jetbrains.com', 'firebase.google.com', 'supabase.com',
  'mongodb.com', 'postgresql.org', 'reddit.com', 'facebook.com', 'instagram.com', 't.me', 'telegram.me',
  'wa.me', 'producthunt.com', 'hashnode.com', 'substack.com', 'gitbook.io', 'zenodo.org', 'doi.org',
  'arxiv.org', 'data.gov.in', 'archive.org', 'web.archive.org', 'bit.ly', 'tinyurl.com', 'forms.gle',
  'hackerearth.com', 'hackerrank.com', 'leetcode.com', 'codechef.com', 'codeforces.com', 'geeksforgeeks.org',
  'coursera.org', 'udemy.com', 'edx.org', 'freecodecamp.org', 'devpost.com', 'unstop.com', 'analyticsvidhya.com',
  'localhost', 'example.com', 'yourdomain.com', 'your-app.vercel.app', 'your-site.netlify.app',
];

// Words that mark a README link as *this project's* running site (not a data source or reference).
const DEMO_HINT = /\b(demo|live|preview|deployed|deployment|hosted (at|on|here)|try it|app link|project link|website link|view (the )?(site|app|project)|visit (the )?(site|app|website))\b/i;
// github.io / gitlab.io sites belong to their subdomain's owner.
const OWNER_SCOPED = ['github.io', 'gitlab.io'];
const ASSET_EXT = /\.(png|jpe?g|gif|svg|webp|ico|bmp|mp4|webm|mov|pdf|zip|gz|tar|exe|dmg|apk|css|js|json|md|txt|ya?ml)(\?|#|$)/i;

function hostMatches(host, list) {
  return list.some((h) => host === h || host.endsWith(`.${h}`));
}

// Platform-owned subdomains on deploy hosts that are dashboards/docs, not user sites.
const PLATFORM_HOSTS = ['app.netlify.com', 'api.netlify.com', 'www.netlify.com', 'docs.netlify.com', 'answers.netlify.com', 'www.herokuapp.com', 'docs.github.io'];

/** True for user sites like foo.vercel.app (subdomain required; the bare platform domain is excluded). */
export function isDeployHost(host) {
  if (PLATFORM_HOSTS.includes(host)) return false;
  return DEPLOY_HOST_SUFFIXES.some((h) => host.endsWith(`.${h}`));
}

function cleanUrl(raw) {
  let u = raw.replace(/[)\].,;:!?*_'"`>]+$/, '').replace(/&amp;/g, '&');
  try {
    const url = new URL(u);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function acceptableSite(url) {
  const host = url.hostname.toLowerCase();
  if (host.includes('{') || host.includes('<') || !host.includes('.')) return false;
  if (/^(your|my|example|username|user)[-.]/.test(host)) return false; // README placeholders
  if (ASSET_EXT.test(url.pathname)) return false;
  if (host === 'huggingface.co') return url.pathname.startsWith('/spaces/');
  if (isDeployHost(host)) return true;
  return !hostMatches(host, IGNORE_HOSTS) && !PLATFORM_HOSTS.includes(host);
}

function keyOf(url) {
  return (url.host + url.pathname).toLowerCase().replace(/\/+$/, '');
}

/**
 * Ordered, de-duplicated candidate URLs with their source.
 * Order: repo homepage → README links on deploy hosts / demo lines → GitHub Pages.
 */
export function buildCandidates({ fullName, homepage, hasPages, readme, deployUrls = [], max = 6 }) {
  const out = [];
  const seen = new Set();
  const add = (url, source) => {
    if (!url || out.length >= max) return;
    const k = keyOf(url);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ url: url.href, source });
  };

  if (homepage) {
    const withProto = /^https?:\/\//i.test(homepage) ? homepage : `https://${homepage}`;
    const url = cleanUrl(withProto);
    if (url && acceptableSite(url)) add(url, 'homepage');
  }

  // URLs the hosting platform reported to GitHub (production + preview deployments).
  for (const raw of deployUrls) {
    const url = cleanUrl(raw);
    if (url && acceptableSite(url)) add(url, 'github-deployments');
  }

  if (readme) {
    // Rank: demo-labelled link on a deploy host (0) → demo-labelled custom domain (1) → any deploy-host link (2).
    const hits = [];
    const owner = (fullName || '').split('/')[0].toLowerCase();
    for (const line of readme.split(/\r?\n/)) {
      const urls = line.match(/https?:\/\/[^\s<>"'`()\[\]]+/g);
      if (!urls) continue;
      const hinted = DEMO_HINT.test(line);
      for (const raw of urls) {
        const url = cleanUrl(raw);
        if (!url || !acceptableSite(url)) continue;
        const host = url.hostname.toLowerCase();
        if (/^[\d.]+$/.test(host)) continue; // bare IPs are almost always data sources, not demos
        const scoped = OWNER_SCOPED.find((s) => host.endsWith(`.${s}`));
        if (scoped && owner && host !== `${owner}.${scoped}`) continue; // someone else's Pages site
        const deploy = isDeployHost(host);
        if (deploy || hinted) hits.push({ url, rank: hinted ? (deploy ? 0 : 1) : 2 });
      }
    }
    hits.sort((a, b) => a.rank - b.rank); // stable: keeps README order within a rank
    for (const h of hits) add(h.url, 'readme');
  }

  if (hasPages && fullName) {
    const [owner, repo] = fullName.split('/');
    const pagesUrl =
      repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
        ? `https://${owner.toLowerCase()}.github.io/`
        : `https://${owner.toLowerCase()}.github.io/${repo}/`;
    add(new URL(pagesUrl), 'github-pages');
  }

  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '—', ndash: '–', hellip: '…' };
export function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z0-9#]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return out;
}

function resolve(href, base) {
  try {
    const u = new URL(href, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

export function parseHtml(html, baseUrl) {
  const head = html.slice(0, 200_000);
  const titleMatch = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const meta = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.name || a.property || '').toLowerCase();
    if (key && a.content && !meta[key]) meta[key] = a.content;
  }
  let favicon = '';
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (/\bicon\b/i.test(a.rel || '') && a.href) {
      favicon = resolve(a.href, baseUrl);
      if (favicon) break;
    }
  }
  const scripts = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const src = resolve(decodeEntities(m[1]), baseUrl);
    if (src) scripts.push(src);
  }
  const text = decodeEntities(
    html
      .replace(/<head[\s>][\s\S]*?<\/head>/i, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  const clip = (s, n) => (s ? decodeEntities(s).replace(/\s+/g, ' ').trim().slice(0, n) : '');
  return {
    title: clip(titleMatch?.[1] || meta['og:title'] || '', 140),
    description: clip(meta.description || meta['og:description'] || '', 300),
    image: meta['og:image'] ? resolve(meta['og:image'], baseUrl) : '',
    favicon: favicon || resolve('/favicon.ico', baseUrl),
    generator: clip(meta.generator || '', 80),
    scripts,
    text,
  };
}

/** UI-looking string literals from a JS bundle ("Sign in", "Export CSV", ...). */
export function uiStrings(js, limit = 4000) {
  const out = [];
  for (const m of js.matchAll(/"([^"\\\n]{3,80})"|'([^'\\\n]{3,80})'/g)) {
    const s = m[1] ?? m[2];
    if (/[a-z]\s+[a-z]/i.test(s) && !/[{}();=<>]|\b(function|return|var|const)\b/.test(s)) {
      out.push(s);
      if (out.length >= limit) break;
    }
  }
  return out.join('\n');
}

/** Bullet points under a "Features"-like heading in the README. */
export function readmeClaimedFeatures(readme, max = 10) {
  if (!readme) return [];
  const lines = readme.split(/\r?\n/);
  const heading = /^\s*(#{1,6}\s*|\*\*|__)?[^\w]*\s*(key\s+)?(features?|functionalit(y|ies)|highlights|capabilities|what (it|this app) does|what can it do)\b/i;
  const items = [];
  let inSection = false;
  for (const line of lines) {
    const isHeading = /^\s*#{1,6}\s/.test(line) || /^\s*(\*\*|__)[^*_]+(\*\*|__)\s*:?\s*$/.test(line);
    if (isHeading) {
      if (inSection && items.length) break;
      inSection = heading.test(line);
      continue;
    }
    if (!inSection) continue;
    const m = line.match(/^\s{0,6}(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (!m) continue;
    const text = m[1]
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[*_`~]+/g, '')
      .replace(/^\[[ x]\]\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length >= 3) items.push(text.length > 160 ? `${text.slice(0, 157)}…` : text);
    if (items.length >= max) break;
  }
  return items;
}
