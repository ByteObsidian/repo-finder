import { getParams, sendJson, allowMethods } from '../lib/http.js';
import { resolveToken, fetchReadme } from '../lib/github.js';
import { safeFetch } from '../lib/net.js';
import { buildCandidates, parseHtml, uiStrings, readmeClaimedFeatures } from '../lib/extract.js';
import { detectFeatures, detectTech, detectHosting, classify } from '../lib/features.js';

// GET /api/analyze?repo=owner/name&branch=main&homepage=<url>&pages=1&language=&topics=a,b&description=
// Finds candidate live URLs, verifies them, and extracts features from the best live one + README.
export default async function handler(req, res) {
  if (!allowMethods(req, res)) return;
  const p = getParams(req);
  const fullName = p.get('repo') || '';
  if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(fullName)) {
    return sendJson(res, 400, { error: 'Invalid repo. Expected owner/name.' });
  }
  const branch = (p.get('branch') || 'main').slice(0, 200);
  const homepage = (p.get('homepage') || '').slice(0, 500);
  const hasPages = p.get('pages') === '1';
  const language = (p.get('language') || '').slice(0, 40);
  const topics = (p.get('topics') || '').slice(0, 1000);
  const description = (p.get('description') || '').slice(0, 1000);

  try {
    const readme = await fetchReadme({ fullName, branch, token: resolveToken(req) });
    const candidates = buildCandidates({ fullName, homepage, hasPages, readme });

    // Probe all candidates in parallel.
    const checks = await Promise.all(
      candidates.map(async (c) => {
        const probe = await safeFetch(c.url);
        const page = probe.ok && probe.body ? parseHtml(probe.body, probe.finalUrl) : null;
        const state = classify(probe, page);
        return { ...c, probe, page, state };
      })
    );

    const best =
      checks.find((c) => c.state === 'live') ||
      checks.find((c) => c.state === 'restricted') ||
      null;

    let site = null;
    let ui = '';
    let code = '';
    if (best && best.state === 'live' && best.page) {
      const html = best.probe.body;
      // Client-rendered apps ship little HTML; read up to 3 same-origin bundles for signals.
      const origin = new URL(best.probe.finalUrl).origin;
      const bundles = best.page.scripts
        .filter((s) => s.startsWith(origin) && !/gtag|analytics|gtm\.js|hotjar|clarity/i.test(s))
        .slice(0, 3);
      const bundleBodies = await Promise.all(
        bundles.map((src) => safeFetch(src, { timeoutMs: 5000, maxBytes: 2_000_000 }).then((r) => (r.ok && r.status < 400 ? r.body : '')))
      );
      const js = bundleBodies.join('\n');
      ui = `${html}\n${uiStrings(js)}`.toLowerCase();
      code = `${html}\n${best.page.scripts.join('\n')}\n${js}`.toLowerCase();
      site = {
        url: best.probe.finalUrl,
        title: best.page.title,
        description: best.page.description,
        favicon: best.page.favicon,
        image: best.page.image,
        hosting: detectHosting(best.probe.finalUrl, best.probe.headers),
        bundlesScanned: bundles.length,
        textLength: best.page.text.length,
      };
    } else if (best) {
      site = {
        url: best.probe.finalUrl || best.url,
        title: '',
        description: '',
        favicon: '',
        hosting: detectHosting(best.probe.finalUrl || best.url, best.probe.headers),
      };
    }

    const readmeCorpus = `${description}\n${topics.replace(/,/g, ' ')}\n${readme}`.toLowerCase();
    const features = detectFeatures({ ui, code, readme: readmeCorpus });
    const tech = detectTech({ code, readme: readmeCorpus, language });

    sendJson(
      res,
      200,
      {
        repo: fullName,
        status: best ? best.state : candidates.length ? 'not-live' : 'no-site',
        site,
        checked: checks.map((c) => ({
          url: c.url,
          source: c.source,
          state: c.state,
          httpStatus: c.probe.ok ? c.probe.status : null,
          finalUrl: c.probe.finalUrl && c.probe.finalUrl !== c.url ? c.probe.finalUrl : null,
          error: c.probe.ok ? null : c.probe.error,
        })),
        features,
        tech,
        claimed: readmeClaimedFeatures(readme),
        readmeFound: !!readme,
        analyzedAt: new Date().toISOString(),
      },
      { cache: true }
    );
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Analysis failed' });
  }
}
