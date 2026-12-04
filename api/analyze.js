import { getParams, sendJson, allowMethods } from '../lib/http.js';
import { resolveToken, fetchReadme, fetchDeploymentUrls } from '../lib/github.js';
import { safeFetch } from '../lib/net.js';
import { buildCandidates, parseHtml, uiStrings, readmeClaimedFeatures } from '../lib/extract.js';
import { detectFeatures, detectTech, detectHosting, classify } from '../lib/features.js';

// GET /api/analyze?repo=owner/name&branch=main&homepage=<url>&pages=1&language=&topics=a,b&description=
// Finds candidate live URLs, verifies them, and extracts features from every live one + the README.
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
    const token = resolveToken(req);
    const [readme, deployUrls] = await Promise.all([
      fetchReadme({ fullName, branch, token }),
      fetchDeploymentUrls({ fullName, token }),
    ]);
    const candidates = buildCandidates({ fullName, homepage, hasPages, readme, deployUrls });
    const readmeCorpus = `${description}\n${topics.replace(/,/g, ' ')}\n${readme}`.toLowerCase();

    // Probe all candidates in parallel.
    const checks = await Promise.all(
      candidates.map(async (c) => {
        const probe = await safeFetch(c.url);
        const page = probe.ok && probe.body ? parseHtml(probe.body, probe.finalUrl) : null;
        return { ...c, probe, page, state: classify(probe, page) };
      })
    );

    // Every distinct live URL becomes a deployment (two links redirecting to the same place count once).
    const seen = new Set();
    const live = checks.filter((c) => {
      if (c.state !== 'live' || !c.page) return false;
      const key = c.probe.finalUrl.replace(/\/+$/, '').toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const deployments = await Promise.all(live.map((c) => analyzeDeployment(c, readmeCorpus, language)));

    let site = deployments[0] ? stripSignals(deployments[0]) : null;
    const restricted = checks.find((c) => c.state === 'restricted');
    if (!site && restricted) {
      const url = restricted.probe.finalUrl || restricted.url;
      site = { url, title: '', description: '', favicon: '', hosting: detectHosting(url, restricted.probe.headers) };
    }

    // Repo-level features/tech = everything seen on any live deployment + README.
    const ui = deployments.map((d) => d.ui).join('\n');
    const code = deployments.map((d) => d.code).join('\n');

    sendJson(
      res,
      200,
      {
        repo: fullName,
        status: deployments.length ? 'live' : restricted ? 'restricted' : candidates.length ? 'not-live' : 'no-site',
        site,
        deployments: deployments.map(stripSignals),
        checked: checks.map((c) => ({
          url: c.url,
          source: c.source,
          state: c.state,
          httpStatus: c.probe.ok ? c.probe.status : null,
          finalUrl: c.probe.finalUrl && c.probe.finalUrl !== c.url ? c.probe.finalUrl : null,
          error: c.probe.ok ? null : c.probe.error,
        })),
        features: detectFeatures({ ui, code, readme: readmeCorpus }),
        tech: detectTech({ code, readme: readmeCorpus, language }),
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

async function analyzeDeployment(check, readmeCorpus, language) {
  const { probe, page } = check;
  const html = probe.body;
  // Client-rendered apps ship little HTML; read up to 3 same-origin bundles for signals.
  const origin = new URL(probe.finalUrl).origin;
  const bundles = page.scripts
    .filter((s) => s.startsWith(origin) && !/gtag|analytics|gtm\.js|hotjar|clarity/i.test(s))
    .slice(0, 3);
  const bodies = await Promise.all(
    bundles.map((src) =>
      safeFetch(src, { timeoutMs: 5000, maxBytes: 2_000_000 }).then((r) => (r.ok && r.status < 400 ? r.body : ''))
    )
  );
  const js = bodies.join('\n');
  const ui = `${html}\n${uiStrings(js)}`.toLowerCase();
  const code = `${html}\n${page.scripts.join('\n')}\n${js}`.toLowerCase();
  return {
    url: probe.finalUrl,
    source: check.source,
    title: page.title,
    description: page.description,
    favicon: page.favicon,
    hosting: detectHosting(probe.finalUrl, probe.headers),
    features: detectFeatures({ ui, code, readme: readmeCorpus }),
    tech: detectTech({ code, readme: readmeCorpus, language }),
    ui,
    code,
  };
}

function stripSignals({ ui, code, ...rest }) {
  return rest;
}
