import { getParams, sendJson, allowMethods } from '../lib/http.js';
import { resolveToken, normalizeTerm, buildQuery, searchRepos, GitHubError } from '../lib/github.js';

// GET /api/search?q=<term>&sort=best|stars|updated|forks&limit=1-50&language=&readme=1&archived=0&forks=0
export default async function handler(req, res) {
  if (!allowMethods(req, res)) return;
  const p = getParams(req);
  const term = normalizeTerm(p.get('q'));
  if (!term) return sendJson(res, 400, { error: 'Enter a search term.' });

  const limit = Math.min(50, Math.max(1, parseInt(p.get('limit') || '20', 10) || 20));
  const q = buildQuery(term, {
    language: (p.get('language') || '').trim(),
    inReadme: p.get('readme') === '1',
    hideArchived: p.get('archived') === '0',
    hideForks: p.get('forks') === '0',
  });

  try {
    const result = await searchRepos({ q, sort: p.get('sort') || 'best', perPage: limit, token: resolveToken(req) });
    sendJson(res, 200, { term, query: q, ...result }, { cache: true });
  } catch (err) {
    const status = err instanceof GitHubError ? err.status : 500;
    sendJson(res, status, { error: err.message || 'Search failed' });
  }
}
