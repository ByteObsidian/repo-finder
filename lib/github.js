const API = 'https://api.github.com';

export function resolveToken(req) {
  const fromClient = req.headers['x-github-token'];
  const token = (Array.isArray(fromClient) ? fromClient[0] : fromClient) || process.env.GITHUB_TOKEN || '';
  return /^[\w-]{20,255}$/.test(token) ? token : '';
}

function ghHeaders(token, accept = 'application/vnd.github+json') {
  const h = {
    Accept: accept,
    'User-Agent': 'repo-finder',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export class GitHubError extends Error {
  constructor(message, status, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

/** Remaining/limit/reset from GitHub's rate-limit headers (resetAt is epoch ms). */
export function readRate(headers) {
  const remaining = headers.get('x-ratelimit-remaining');
  const limit = headers.get('x-ratelimit-limit');
  const reset = Number(headers.get('x-ratelimit-reset'));
  if (remaining === null || limit === null) return null;
  return { remaining: Number(remaining), limit: Number(limit), resetAt: reset ? reset * 1000 : null };
}

async function ghError(res, token) {
  let msg = '';
  try {
    msg = (await res.json()).message || '';
  } catch {}
  const remaining = res.headers.get('x-ratelimit-remaining');
  if ((res.status === 403 || res.status === 429) && (remaining === '0' || /rate limit/i.test(msg))) {
    // Secondary limits send Retry-After (seconds); primary limits send X-RateLimit-Reset (epoch seconds).
    const retryAfter = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const resetAt = retryAfter ? Date.now() + retryAfter * 1000 : reset ? reset * 1000 : Date.now() + 60_000;
    const hint = token
      ? ''
      : ' Add a GitHub token in Settings (or set GITHUB_TOKEN on Vercel) for much higher limits.';
    return new GitHubError(`GitHub rate limit reached.${hint}`, 429, { resetAt, rate: readRate(res.headers) });
  }
  if (res.status === 401) return new GitHubError('GitHub rejected the token. Check it in Settings.', 401);
  if (res.status === 422) return new GitHubError(`GitHub could not run that search: ${msg || 'invalid query'}`, 422);
  return new GitHubError(`GitHub API error ${res.status}${msg ? `: ${msg}` : ''}`, 502);
}

/** Turn whatever the user typed into a search term. Accepts a pasted github.com/search URL too. */
export function normalizeTerm(input) {
  let term = String(input || '').trim();
  if (/^https?:\/\/(www\.)?github\.com\/search/i.test(term)) {
    try {
      term = new URL(term).searchParams.get('q') || '';
    } catch {}
  }
  return term.replace(/\s+/g, ' ').slice(0, 200);
}

export function buildQuery(term, { language, inReadme, hideArchived, hideForks }) {
  const parts = [term];
  if (inReadme && !/\bin:/.test(term)) parts.push('in:name,description,topics,readme');
  if (language && /^[\w#+.\- ]{1,40}$/.test(language)) {
    parts.push(/\s/.test(language) ? `language:"${language}"` : `language:${language}`);
  }
  if (hideArchived && !/\barchived:/.test(term)) parts.push('archived:false');
  if (hideForks && !/\bfork:/.test(term)) parts.push('fork:false');
  return parts.join(' ');
}

// GitHub search returns at most 1,000 results per query (10 pages of 100).
export const SEARCH_CAP = 1000;

export async function searchRepos({ q, sort, perPage, page = 1, token }) {
  const params = new URLSearchParams({ q, per_page: String(perPage), page: String(page) });
  if (sort === 'stars' || sort === 'updated' || sort === 'forks') {
    params.set('sort', sort);
    params.set('order', 'desc');
  }
  const res = await fetch(`${API}/search/repositories?${params}`, { headers: ghHeaders(token) });
  if (!res.ok) throw await ghError(res, token);
  const data = await res.json();
  return {
    rate: readRate(res.headers),
    total: data.total_count,
    incomplete: data.incomplete_results,
    repos: data.items.map(slimRepo),
  };
}

function slimRepo(r) {
  return {
    fullName: r.full_name,
    owner: r.owner?.login,
    name: r.name,
    url: r.html_url,
    description: r.description || '',
    stars: r.stargazers_count,
    forks: r.forks_count,
    language: r.language || '',
    topics: r.topics || [],
    homepage: r.homepage || '',
    hasPages: !!r.has_pages,
    defaultBranch: r.default_branch || 'main',
    updatedAt: r.pushed_at || r.updated_at,
    license: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : '',
    archived: !!r.archived,
    fork: !!r.fork,
    avatar: r.owner?.avatar_url || '',
  };
}

/**
 * URLs from the repo's GitHub Deployments (what Vercel/Netlify/etc. report back to GitHub),
 * e.g. production and preview URLs. Costs a few API calls, so it only runs with a token.
 */
export async function fetchDeploymentUrls({ fullName, token, maxEnvironments = 3 }) {
  if (!token) return [];
  const get = async (path) => {
    const res = await fetch(`${API}${path}`, { headers: ghHeaders(token), signal: AbortSignal.timeout(5000) });
    return res.ok ? res.json() : [];
  };
  try {
    const deployments = await get(`/repos/${fullName}/deployments?per_page=30`);
    if (!Array.isArray(deployments) || !deployments.length) return [];
    // Newest deployment per environment; production-like environments first.
    const latest = new Map();
    for (const d of deployments) if (!latest.has(d.environment)) latest.set(d.environment, d);
    const ordered = [...latest.values()]
      .sort((a, b) => Number(/prod/i.test(b.environment)) - Number(/prod/i.test(a.environment)))
      .slice(0, maxEnvironments);
    const urls = await Promise.all(
      ordered.map(async (d) => {
        const statuses = await get(`/repos/${fullName}/deployments/${d.id}/statuses?per_page=5`);
        const ok = Array.isArray(statuses) ? statuses.find((s) => s.state === 'success') : null;
        return ok?.environment_url || '';
      })
    );
    return urls.filter((u) => /^https?:\/\//i.test(u));
  } catch {
    return [];
  }
}

/** README text. Tries raw.githubusercontent first (no API quota), then the API. */
export async function fetchReadme({ fullName, branch, token }) {
  const names = ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README'];
  for (const name of names) {
    try {
      const res = await fetch(
        `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${name}`,
        { headers: { 'User-Agent': 'repo-finder' }, signal: AbortSignal.timeout(5000) }
      );
      if (res.ok) return (await res.text()).slice(0, 300_000);
    } catch {}
  }
  try {
    const res = await fetch(`${API}/repos/${fullName}/readme`, {
      headers: ghHeaders(token, 'application/vnd.github.raw+json'),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return (await res.text()).slice(0, 300_000);
  } catch {}
  return '';
}
