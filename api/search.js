import { getParams, sendJson, allowMethods } from '../lib/http.js';
import { resolveToken, normalizeTerm, buildQuery, searchRepos, GitHubError, SEARCH_CAP } from '../lib/github.js';

// GET /api/search?q=<term>&sort=best|stars|updated|forks&limit=1-100&page=1-10&language=&readme=1&archived=0&forks=0
// One page per call; the browser pages through when the user asks for more than 100 results.
export default async function handler(req, res) {
  if (!allowMethods(req, res)) return;
  const p = getParams(req);
  const term = normalizeTerm(p.get('q'));
  if (!term) return sendJson(res, 400, { error: 'Enter a search term.' });

  const limit = Math.min(100, Math.max(1, parseInt(p.get('limit') || '20', 10) || 20));
  const page = Math.max(1, parseInt(p.get('page') || '1', 10) || 1);
  if ((page - 1) * limit >= SEARCH_CAP) {
    return sendJson(res, 400, { error: `GitHub only returns the first ${SEARCH_CAP} results of a search.` });
  }
  const q = buildQuery(term, {
    language: (p.get('language') || '').trim(),
    inReadme: p.get('readme') === '1',
    hideArchived: p.get('archived') === '0',
    hideForks: p.get('forks') === '0',
  });

  try {
    const result = await searchRepos({ q, sort: p.get('sort') || 'best', perPage: limit, page, token: resolveToken(req) });
    // Not edge-cached: the response carries live rate-limit numbers for the countdown.
    sendJson(res, 200, { term, query: q, page, cap: SEARCH_CAP, ...result });
  } catch (err) {
    const status = err instanceof GitHubError ? err.status : 500;
    sendJson(res, status, {
      error: err.message || 'Search failed',
      ...(err.resetAt ? { rateLimited: true, resetAt: err.resetAt, rate: err.rate || null } : {}),
    });
  }
}
