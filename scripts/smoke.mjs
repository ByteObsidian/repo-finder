// Offline checks for the extraction / detection logic. Run: npm test
import assert from 'node:assert/strict';
import { buildCandidates, parseHtml, readmeClaimedFeatures, uiStrings } from '../lib/extract.js';
import { detectFeatures, detectTech, detectHosting, classify } from '../lib/features.js';
import { normalizeTerm, buildQuery } from '../lib/github.js';
import { assertPublicUrl } from '../lib/net.js';

let passed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}\n       ${err.message}`);
    process.exitCode = 1;
  }
};

const README = `
# MPLADS Tracker
[![Vercel](https://img.shields.io/badge/vercel-live-black)](https://mplads-tracker.vercel.app)
Live demo: https://mplads.example.org/dashboard.
Built with [Next.js](https://nextjs.org) and Tailwind CSS. Data stored in Supabase.
![screenshot](https://raw.githubusercontent.com/a/b/main/shot.png)
Deploy your own: https://vercel.com/new/clone?repository-url=https://github.com/a/b
Docs at https://your-app.vercel.app

## Features
- 🔍 **Search** MPs by constituency
- Interactive [charts](https://x.y) of fund utilisation
- Export to CSV
- [x] Dark mode

## Install
- npm install
`;

await test('normalizeTerm accepts plain terms and pasted search URLs', () => {
  assert.equal(normalizeTerm('  expense   tracker '), 'expense tracker');
  assert.equal(normalizeTerm('https://github.com/search?q=mplads+search&type=repositories'), 'mplads search');
});

await test('buildQuery adds qualifiers', () => {
  assert.equal(
    buildQuery('mplads', { language: 'JavaScript', inReadme: true, hideArchived: true, hideForks: true }),
    'mplads in:name,description,topics,readme language:JavaScript archived:false fork:false'
  );
  assert.equal(buildQuery('x', { language: 'Jupyter Notebook' }), 'x language:"Jupyter Notebook"');
});

await test('buildCandidates orders homepage → readme → pages and filters noise', () => {
  const c = buildCandidates({ fullName: 'Alice/mplads', homepage: 'mplads.in', hasPages: true, readme: README });
  assert.deepEqual(
    c.map((x) => [x.url, x.source]),
    [
      ['https://mplads.in/', 'homepage'],
      ['https://mplads-tracker.vercel.app/', 'readme'],
      ['https://mplads.example.org/dashboard', 'readme'],
      ['https://alice.github.io/mplads/', 'github-pages'],
    ]
  );
});

await test('buildCandidates ignores github.com homepage and user-site pages URL', () => {
  const c = buildCandidates({ fullName: 'bob/bob.github.io', homepage: 'https://github.com/bob', hasPages: true, readme: '' });
  assert.deepEqual(c, [{ url: 'https://bob.github.io/', source: 'github-pages' }]);
});

await test("buildCandidates skips data-source links and other owners' Pages sites", () => {
  const readme = 'Data source website: http://164.100.68.116/x\nSee https://ramseraph.github.io/opendata/ for the live LGD data';
  assert.deepEqual(buildCandidates({ fullName: 'Vonter/x', homepage: '', hasPages: false, readme }), []);
});

await test('readmeClaimedFeatures extracts the Features section only', () => {
  assert.deepEqual(readmeClaimedFeatures(README), [
    '🔍 Search MPs by constituency',
    'Interactive charts of fund utilisation',
    'Export to CSV',
    'Dark mode',
  ]);
});

await test('parseHtml reads title, description, favicon, scripts', () => {
  const p = parseHtml(
    `<html><head><title>MPLADS &amp; Funds</title><meta content="Track funds" name="description">
     <link rel="shortcut icon" href="/fav.png"><script src="/_next/static/app.js"></script></head>
     <body><h1>Hello</h1><script>var x=1</script></body></html>`,
    'https://a.vercel.app/x'
  );
  assert.equal(p.title, 'MPLADS & Funds');
  assert.equal(p.description, 'Track funds');
  assert.equal(p.favicon, 'https://a.vercel.app/fav.png');
  assert.deepEqual(p.scripts, ['https://a.vercel.app/_next/static/app.js']);
  assert.equal(p.text, 'Hello');
});

await test('feature + tech detection distinguishes site vs readme', () => {
  const js = 'const a="Sign in with Google";const b="Export CSV";import("recharts");x.filter(y)';
  const html = '<div id="__next"></div><script src="/_next/static/chunks/main.js"></script>';
  const ui = `${html}\n${uiStrings(js)}`.toLowerCase();
  const code = `${html}\n${js}`.toLowerCase();
  const f = Object.fromEntries(detectFeatures({ ui, code, readme: README.toLowerCase() }).map((x) => [x.id, x.sources]));
  assert.deepEqual(f.auth, ['site']);
  assert.deepEqual(f.export, ['site', 'readme']);
  assert.deepEqual(f.charts, ['site', 'readme']);
  assert.deepEqual(f.search, ['readme']);
  assert.equal(f.filters, undefined, 'Array.filter in JS must not count as a Filters feature');
  const t = detectTech({ code, readme: README.toLowerCase(), language: 'TypeScript' }).map((x) => x.label);
  assert.ok(t.includes('Next.js') && t.includes('Tailwind CSS') && t.includes('Supabase') && t.includes('TypeScript'));
});

await test('hosting + classification', () => {
  assert.equal(detectHosting('https://x.com', { 'x-vercel-id': 'bom1::abc' }), 'Vercel');
  assert.equal(detectHosting('https://foo.github.io/bar/', {}), 'GitHub Pages');
  assert.equal(classify({ ok: true, status: 200, body: '<title>Home</title>' }, { title: 'Home' }), 'live');
  assert.equal(classify({ ok: true, status: 401, body: '' }, null), 'restricted');
  assert.equal(classify({ ok: true, status: 404, body: '' }, null), 'down');
  assert.equal(classify({ ok: true, status: 200, body: 'This domain is for sale!' }, { title: 'x' }), 'parked');
  assert.equal(classify({ ok: false, error: 'Timed out' }, null), 'unreachable');
});

await test('SSRF guard blocks private targets', async () => {
  for (const u of ['http://127.0.0.1/', 'http://localhost:3000', 'http://169.254.169.254/latest', 'http://10.1.2.3', 'http://[::1]/', 'file:///etc/passwd']) {
    await assert.rejects(assertPublicUrl(u), undefined, u);
  }
  await assertPublicUrl('https://1.1.1.1/');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
