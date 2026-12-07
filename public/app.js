const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const CONCURRENCY = 5;
const PAGE_SIZE = 100; // GitHub's max per search page
const SEARCH_CAP = 1000; // GitHub never returns more than this for one search

const STATE_LABEL = {
  live: 'Live',
  restricted: 'Login required',
  parked: 'Parked domain',
  down: 'Site down',
  unreachable: 'Unreachable',
  'not-live': 'Not live',
  'no-site': 'No site found',
  error: 'Error',
  pending: 'Checking…',
};

const ICON = {
  ext: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  eye: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  open: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};

const state = {
  runId: 0,
  running: false,
  searching: false,
  term: '',
  total: 0,
  repos: [],
  results: new Map(),
  filter: 'live',
  sort: 'order',
  tab: 'repos',
  rate: null, // { remaining, limit, resetAt } for GitHub search
};

/* ---------- storage (never required) ---------- */
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
};

/* ---------- helpers ---------- */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeHref = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');
const fmtNum = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n ?? 0));
const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };
const prettyUrl = (u) => String(u || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function timeAgo(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600]];
  for (const [name, secs] of units) {
    const v = Math.floor(s / secs);
    if (v >= 1) return `${v} ${name}${v > 1 ? 's' : ''} ago`;
  }
  return 'just now';
}

async function api(path) {
  const token = store.get('ghToken');
  const res = await fetch(path, { headers: token ? { 'x-github-token': token } : {} });
  let data;
  try { data = await res.json(); } catch { data = { error: `Server error (${res.status})` }; }
  if (data.rate) updateRate(data.rate);
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    if (data.rateLimited) {
      err.resetAt = data.resetAt;
      updateRate({ ...(data.rate || {}), remaining: 0, resetAt: data.resetAt });
    }
    throw err;
  }
  return data;
}

/* ---------- GitHub rate limit ---------- */
const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function updateRate(rate) {
  if (!rate || rate.resetAt == null) return;
  state.rate = rate;
  renderLimit();
}

// Ticks every second so the countdown stays live.
function renderLimit() {
  const el = $('#limitInfo');
  const r = state.rate;
  if (!r) return (el.hidden = true);
  const left = r.resetAt - Date.now();
  el.hidden = false;
  if (left <= 0) {
    el.className = 'limit-info';
    el.innerHTML = r.limit ? `GitHub search limit has reset: <b>${r.limit}</b> searches available` : 'GitHub search limit has reset';
    return;
  }
  el.className = `limit-info${r.remaining === 0 ? ' out' : r.limit && r.remaining / r.limit <= 0.3 ? ' low' : ''}`;
  el.innerHTML =
    r.remaining === 0
      ? `GitHub search limit reached · resets in <b>${fmtClock(left)}</b>`
      : `GitHub searches left: <b>${r.remaining}</b>${r.limit ? ` of ${r.limit}` : ''} · resets in <b>${fmtClock(left)}</b>`;
}
setInterval(renderLimit, 1000);

/** Wait out a rate limit with a live countdown. Resolves false if the scan was stopped meanwhile. */
async function waitForReset(runId, resetAt, what) {
  state.limitWait = { resetAt };
  try {
    while (runId === state.runId) {
      const left = resetAt - Date.now();
      if (left <= 0) return true;
      // Mid-scan, fold the countdown into the normal progress line; before results, show it alone.
      if (state.progressFn) state.progressFn();
      else setProgress(`GitHub limit reached ${what}. Resuming in ${fmtClock(left)}…`, null);
      await sleep(Math.min(1000, left));
    }
    return false;
  } finally {
    state.limitWait = null;
  }
}

/** One search page, retrying after the limit resets (only if the wait is reasonable). */
async function searchPage(runId, params, what) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await api(`/api/search?${params}`);
    } catch (err) {
      const wait = err.resetAt ? err.resetAt - Date.now() : Infinity;
      if (!err.resetAt || wait > 15 * 60_000) throw err;
      if (!(await waitForReset(runId, err.resetAt + 1000, what))) return null;
    }
  }
  throw new Error('GitHub kept refusing searches. Try again in a minute.');
}

function statusOf(repo) {
  const r = state.results.get(repo.fullName);
  if (!r) return 'pending';
  if (r.error) return 'error';
  return r.status;
}
const deploymentsOf = (repo) => state.results.get(repo.fullName)?.deployments || [];

/* ---------- scan ---------- */
async function runScan(term) {
  const runId = ++state.runId;
  Object.assign(state, { running: true, searching: true, term, total: 0, repos: [], results: new Map(), progressFn: null });

  showAlert('');
  $('#empty').hidden = true;
  $('#results').hidden = true;
  $('#clearBtn').hidden = false;
  setBusy(true);
  setProgress('Searching GitHub…', null);

  const limitValue = $('#limit').value;
  const want = limitValue === 'all' ? SEARCH_CAP : Number(limitValue);
  const perPage = Math.min(PAGE_SIZE, want);
  const baseParams = {
    q: term,
    sort: $('#sort').value,
    limit: String(perPage),
    language: $('#language').value.trim(),
    readme: $('#inReadme').checked ? '1' : '0',
    archived: $('#hideArchived').checked ? '0' : '1',
    forks: $('#hideForks').checked ? '0' : '1',
  };

  // First page: needed before anything can be shown.
  let first;
  try {
    first = await searchPage(runId, new URLSearchParams({ ...baseParams, page: '1' }), 'before the search could start');
  } catch (err) {
    if (runId !== state.runId) return;
    finish(runId);
    showAlert(err.resetAt ? `${err.message} You can search again in about ${fmtClock(err.resetAt - Date.now())}.` : err.message);
    $('#empty').hidden = false;
    return;
  }
  if (runId !== state.runId || !first) return;

  state.total = first.total;
  const target = Math.min(want, first.total, SEARCH_CAP);
  const seen = new Set();
  const queue = [];
  const addRepos = (list) => {
    for (const r of list) {
      if (seen.has(r.fullName) || state.repos.length >= target) continue;
      seen.add(r.fullName);
      const repo = { ...r, order: state.repos.length };
      state.repos.push(repo);
      queue.push(repo);
    }
  };
  addRepos(first.repos);
  $('#results').hidden = false;

  if (!state.repos.length) {
    finish(runId);
    renderAll();
    $('#grid').innerHTML = `<div class="dt-empty">Nothing on GitHub matched “${esc(term)}”. Try fewer or broader words, or turn on “Also match README text” under Search options.</div>`;
    return;
  }

  // Remaining pages load in the background while the first ones are being analyzed.
  const loadMore = (async () => {
    let page = 2;
    while (runId === state.runId && state.repos.length < target && (page - 1) * perPage < SEARCH_CAP) {
      try {
        const data = await searchPage(
          runId,
          new URLSearchParams({ ...baseParams, page: String(page) }),
          `while loading more results (${state.repos.length} so far)`
        );
        if (runId !== state.runId || !data) return;
        progress();
        const before = state.repos.length;
        addRepos(data.repos);
        if (data.repos.length < perPage || state.repos.length === before) break;
        page++;
        scheduleRender();
      } catch (err) {
        if (runId !== state.runId) return;
        showAlert(`Stopped loading more results after ${state.repos.length}: ${err.message} The ones already found are still being checked.`);
        break;
      }
    }
    state.searching = false;
  })();

  let done = 0;
  const progress = () => {
    if (runId !== state.runId) return;
    const more = state.limitWait
      ? ` · GitHub limit reached, loading more in ${fmtClock(state.limitWait.resetAt - Date.now())}`
      : state.searching
        ? ` (loading more, ${state.repos.length} of ${target} so far)`
        : '';
    setProgress(`Found ${plural(state.repos.length, 'repo')}${more}. Visiting their sites… ${done} / ${state.repos.length}`, done / Math.max(target, 1));
  };
  state.progressFn = progress;
  progress();

  const worker = async () => {
    while (runId === state.runId) {
      const repo = queue.shift();
      if (!repo) {
        if (!state.searching) return;
        await sleep(150);
        continue;
      }
      try {
        const params = new URLSearchParams({
          repo: repo.fullName,
          branch: repo.defaultBranch,
          homepage: repo.homepage || '',
          pages: repo.hasPages ? '1' : '0',
          language: repo.language || '',
          topics: repo.topics.join(','),
          description: repo.description.slice(0, 500),
        });
        const result = await api(`/api/analyze?${params}`);
        if (runId !== state.runId) return;
        state.results.set(repo.fullName, result);
      } catch (err) {
        if (runId !== state.runId) return;
        state.results.set(repo.fullName, { error: err.message });
      }
      done++;
      progress();
      scheduleRender();
    }
  };
  await Promise.all([loadMore, ...Array.from({ length: CONCURRENCY }, worker)]);
  if (runId === state.runId) {
    finish(runId);
    renderAll();
  }
}

function finish(runId) {
  if (runId !== state.runId) return;
  state.running = false;
  state.searching = false;
  setBusy(false);
  $('#progress').hidden = true;
}

// Cancel any running scan and go back to the start screen.
function clearResults() {
  state.runId++;
  clearTimeout(renderTimer);
  renderTimer = null;
  Object.assign(state, { running: false, searching: false, term: '', total: 0, repos: [], results: new Map() });
  setBusy(false);
  showAlert('');
  $('#progress').hidden = true;
  $('#results').hidden = true;
  $('#grid').innerHTML = '';
  $('#stats').innerHTML = '';
  $('#footSummary').innerHTML = '';
  $('#panel-landscape').innerHTML = '';
  if ($('#details').open) $('#details').close();
  $('#empty').hidden = false;
  $('#clearBtn').hidden = true;
  $('#q').value = '';
  $('#q').focus();
}

function stopScan() {
  state.runId++;
  state.running = false;
  state.searching = false;
  setBusy(false);
  $('#progress').hidden = true;
  renderAll();
}

/* ---------- UI state ---------- */
function setBusy(busy) {
  const btn = $('#scanBtn');
  btn.disabled = busy;
  $('.btn-label', btn).textContent = busy ? 'Scanning…' : 'Scan';
}

function setProgress(text, fraction) {
  $('#progress').hidden = false;
  $('#progressText').textContent = text;
  const bar = $('#progressBar').parentElement;
  bar.classList.toggle('indeterminate', fraction === null);
  $('#progressBar').style.width = fraction === null ? '' : `${Math.round(Math.min(1, fraction) * 100)}%`;
}

function showAlert(msg) {
  const el = $('#alert');
  el.hidden = !msg;
  el.textContent = msg;
}

/* ---------- rendering ---------- */
// Big scans finish hundreds of repos; batch re-renders so the page stays responsive.
let renderTimer = null;
function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderAll();
  }, state.repos.length > 100 ? 400 : 120);
}

function renderAll() {
  renderStats();
  renderTable();
  if (state.tab === 'landscape') renderLandscape();
}

function counts() {
  const c = { scanned: 0, live: 0, links: 0, restricted: 0, other: 0 };
  for (const repo of state.repos) {
    const s = statusOf(repo);
    if (s === 'pending') continue;
    c.scanned++;
    if (s === 'live') {
      c.live++;
      c.links += deploymentsOf(repo).length;
    } else if (s === 'restricted') c.restricted++;
    else c.other++;
  }
  return c;
}

function renderStats() {
  const c = counts();
  const pct = c.scanned ? Math.round((c.live / c.scanned) * 100) : 0;
  $('#stats').innerHTML = `
    <div class="stat"><div class="n">${fmtNum(state.total)}</div><div class="l">GitHub matches for “${esc(state.term)}”</div></div>
    <div class="stat"><div class="n">${c.scanned}<span class="muted" style="font-size:15px;font-weight:500"> / ${state.repos.length}</span></div><div class="l">Repositories scanned</div></div>
    <div class="stat live"><div class="n">${c.live}</div><div class="l">Repos with a live site${c.scanned ? ` · ${pct}%` : ''}</div></div>
    <div class="stat warn"><div class="n">${c.restricted}</div><div class="l">Behind a login</div></div>
    <div class="stat"><div class="n">${c.other}</div><div class="l">No working site</div></div>`;
}

function sortedRepos() {
  const feats = (r) => state.results.get(r.fullName)?.features?.length || 0;
  const sorters = {
    order: (a, b) => a.order - b.order,
    stars: (a, b) => b.stars - a.stars,
    features: (a, b) => feats(b) - feats(a) || b.stars - a.stars,
    updated: (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
  };
  return [...state.repos].sort(sorters[state.sort] || sorters.order);
}

function renderTable() {
  const rows = [];
  for (const repo of sortedRepos()) {
    const s = statusOf(repo);
    const deps = deploymentsOf(repo);
    if (deps.length) deps.forEach((d) => rows.push(rowHtml(repo, d, s)));
    else if (state.filter === 'all') rows.push(rowHtml(repo, null, s));
  }
  $('#grid').innerHTML = rows.length
    ? rows.join('')
    : `<div class="dt-empty">${state.running ? 'No live sites yet. Still checking…' : state.filter === 'live' ? 'None of these repos have a working live site. Switch to “All repos” to see what was checked.' : 'Nothing to show.'}</div>`;

  const c = counts();
  let summary = `Showing <b>${c.links}</b> live deployment link${c.links === 1 ? '' : 's'} across <b>${c.live}</b> repositor${c.live === 1 ? 'y' : 'ies'}`;
  const without = c.scanned - c.live;
  if (without && state.filter === 'all') summary += ` · <b>${without}</b> without a working site`;
  if (without && state.filter === 'live') summary += ` · ${without} other repo${without === 1 ? '' : 's'} had no live site (<button class="link-btn" type="button" data-show-all>show them</button>)`;
  if (state.running) summary += ' · still scanning…';
  $('#footSummary').innerHTML = summary;
}

function rowHtml(repo, dep, s) {
  const r = state.results.get(repo.fullName);
  const featureCount = dep ? dep.features.length : r?.features?.length || 0;
  const sub = repo.description || repo.name;

  let depCell;
  let actions = '';
  if (dep) {
    depCell = `<a class="dep-link" href="${safeHref(dep.url)}" target="_blank" rel="noopener noreferrer">${esc(prettyUrl(dep.url))}<span class="ext">${ICON.ext}</span></a>
      ${dep.title || dep.hosting ? `<div class="dep-meta">${esc([dep.hosting, dep.title].filter(Boolean).join(' · '))}</div>` : ''}`;
    actions = `<button class="act" type="button" data-copy="${esc(dep.url)}" title="Copy link" aria-label="Copy link">${ICON.copy}</button>
      <a class="act" href="${safeHref(dep.url)}" target="_blank" rel="noopener noreferrer" title="Open site" aria-label="Open site">${ICON.open}</a>`;
  } else if (s === 'pending') {
    depCell = `<div class="skeleton" style="width:60%;margin-top:6px"></div>`;
  } else if (s === 'error') {
    depCell = `<div class="dep-none error"><b>Couldn't check</b> · ${esc(r.error)}</div>`;
  } else if (s === 'restricted' && r.site) {
    depCell = `<div class="dep-none restricted"><b>Login required</b> · <a href="${safeHref(r.site.url)}" target="_blank" rel="noopener noreferrer">${esc(prettyUrl(r.site.url))}</a></div>`;
  } else if (s === 'no-site') {
    depCell = `<div class="dep-none"><b>No site found</b> · no website, demo link or Pages site</div>`;
  } else {
    depCell = `<div class="dep-none ${esc(s)}"><b>${esc(STATE_LABEL[s] || s)}</b> · ${plural(r.checked.length, 'link')} tried, none working</div>`;
  }

  return `<div class="dt-row" role="row">
      <div class="dt-repo" role="cell">
        <div class="dt-repo-line">
          <a class="dt-repo-name" href="${safeHref(repo.url)}" target="_blank" rel="noopener noreferrer">github.com/${esc(repo.fullName)}</a>
          <a class="ext" href="${safeHref(repo.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open repository on GitHub">${ICON.ext}</a>
          ${r ? `<button class="view-btn" type="button" data-details="${esc(repo.fullName)}">${ICON.eye}View Details</button>` : ''}
        </div>
        <div class="dt-sub" title="${esc(sub)}">${esc(sub)}</div>
        ${r && !r.error ? `<span class="pill ${featureCount ? '' : 'zero'}">${plural(featureCount, 'feature')}</span>` : ''}
      </div>
      <div class="dt-dep" role="cell">${depCell}</div>
      <div class="dt-actions" role="cell">${actions}</div>
    </div>`;
}

/* ---------- details ---------- */
function featureChips(features) {
  return features
    .map((f) => {
      const onSite = f.sources.includes('site');
      return `<span class="chip feat ${onSite ? 'site' : ''}" title="${onSite ? 'Seen on the live site' : 'The README says so'}"><b class="src ${onSite ? 'site' : 'readme'}">${onSite ? '●' : '○'}</b>${esc(f.label)}</span>`;
    })
    .join('');
}

function openDetails(fullName) {
  const repo = state.repos.find((x) => x.fullName === fullName);
  const r = state.results.get(fullName);
  if (!repo || !r) return;
  const s = statusOf(repo);

  const meta = [
    `<span>★ ${fmtNum(repo.stars)} stars</span>`,
    repo.forks ? `<span>${fmtNum(repo.forks)} forks</span>` : '',
    repo.language && `<span>${esc(repo.language)}</span>`,
    repo.updatedAt && `<span>Updated ${timeAgo(repo.updatedAt)}</span>`,
    repo.license && `<span>${esc(repo.license)}</span>`,
    repo.archived && `<span>Archived</span>`,
  ].filter(Boolean).join('');

  const sections = [];
  if (r.error) {
    sections.push(`<div class="d-sec"><p class="note">We couldn't check this repo: ${esc(r.error)}</p></div>`);
  } else {
    const deps = r.deployments || [];
    if (deps.length) {
      sections.push(`<div class="d-sec"><h4>Live deployments (${deps.length})</h4>${deps
        .map((d) => {
          const ico = d.favicon
            ? `<img src="${safeHref(d.favicon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'fallback-ico'}))">`
            : '<span class="fallback-ico"></span>';
          return `<div class="d-dep">${ico}<div class="d-dep-body">
              <div class="d-dep-title">${esc(d.title || hostOf(d.url))}</div>
              <a class="d-dep-url" href="${safeHref(d.url)}" target="_blank" rel="noopener noreferrer">${esc(prettyUrl(d.url))}</a>
              <div class="note">${esc([d.hosting, `found via ${d.source}`].filter(Boolean).join(' · '))}</div>
              ${d.description ? `<div class="note" style="margin-top:4px">${esc(d.description)}</div>` : ''}
            </div><span class="pill count ${d.features.length ? '' : 'zero'}">${plural(d.features.length, 'feature')}</span></div>`;
        })
        .join('')}</div>`);
    } else {
      const why = {
        restricted: 'The site is up but asks for a login before showing anything, so features come from the README.',
        'no-site': "We couldn't find a website, demo link or GitHub Pages site for this repo.",
      }[s] || 'We tried the links below, but none of them led to a working site.';
      sections.push(`<div class="d-sec"><h4>Deployment</h4><p class="note"><span class="badge ${esc(s)}">${esc(STATE_LABEL[s] || s)}</span>&nbsp; ${why}</p></div>`);
    }
    if (r.features.length) {
      sections.push(`<div class="d-sec"><h4>Features (${r.features.length})</h4><div class="chips">${featureChips(r.features)}</div>
        <p class="note" style="margin-top:8px">● seen on the live site · ○ the README says so</p></div>`);
    }
    if (r.tech.length) {
      sections.push(`<div class="d-sec"><h4>Built with</h4><div class="chips">${r.tech.map((t) => `<span class="chip tech">${esc(t.label)}</span>`).join('')}</div></div>`);
    }
    if (r.claimed.length) {
      sections.push(`<div class="d-sec"><h4>What the README lists</h4><ul class="d-list">${r.claimed.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`);
    }
    if (r.checked.length) {
      sections.push(`<div class="d-sec"><h4>Links we checked</h4><ul class="checked-list">${r.checked
        .map((c) => `<li><span class="st ${esc(c.state)}">${esc(c.httpStatus ?? (c.state === 'unreachable' ? 'fail' : c.state))}</span><span><a href="${safeHref(c.url)}" target="_blank" rel="noopener noreferrer">${esc(prettyUrl(c.url))}</a> <span class="muted">from ${esc(c.source)}${c.error ? ` · ${esc(c.error)}` : ''}</span></span></li>`)
        .join('')}</ul></div>`);
    }
  }

  $('#detailsBody').innerHTML = `
    <div class="d-head">
      ${repo.avatar ? `<img src="${safeHref(repo.avatar + '&s=72')}" alt="">` : ''}
      <h3 id="detailsTitle"><a href="${safeHref(repo.url)}" target="_blank" rel="noopener noreferrer">github.com/${esc(repo.fullName)}</a></h3>
    </div>
    ${repo.description ? `<p class="d-desc">${esc(repo.description)}</p>` : ''}
    <div class="d-meta">${meta}</div>
    ${sections.join('')}`;
  $('#details').showModal();
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  btn.innerHTML = ICON.check;
  btn.classList.add('done');
  btn.title = 'Copied';
  setTimeout(() => {
    btn.innerHTML = ICON.copy;
    btn.classList.remove('done');
    btn.title = 'Copy link';
  }, 1500);
}

/* ---------- landscape ---------- */
function analyzed() {
  return state.repos
    .map((repo) => ({ repo, r: state.results.get(repo.fullName) }))
    .filter((x) => x.r && !x.r.error);
}

function tally(items, key) {
  const m = new Map();
  for (const it of items) for (const k of key(it)) m.set(k, (m.get(k) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function renderLandscape() {
  const panel = $('#panel-landscape');
  const all = analyzed();
  if (!all.length) {
    panel.innerHTML = `<p class="note">${state.running ? 'Results will show up here as repos are checked…' : 'No analyzed repositories yet.'}</p>`;
    return;
  }
  const featCols = tally(all, (x) => x.r.features.map((f) => f.label)).map(([f]) => f);
  const rank = { live: 0, restricted: 1 };
  const rows = [...all].sort((a, b) => (rank[a.r.status] ?? 2) - (rank[b.r.status] ?? 2) || b.r.features.length - a.r.features.length);

  const matrix = `
    <div class="matrix-wrap"><table class="matrix">
      <thead><tr>
        <th class="repo-col">Repository</th><th>Status</th><th>★</th><th>Hosting</th>
        ${featCols.map((f) => `<th class="feat-h">${esc(f)}</th>`).join('')}
        <th>Total</th>
      </tr></thead>
      <tbody>
        ${rows.map(({ repo, r }) => {
          const byLabel = new Map(r.features.map((f) => [f.label, f]));
          return `<tr>
            <td class="repo-col"><a href="${safeHref(r.site?.url || repo.url)}" target="_blank" rel="noopener noreferrer" title="${esc(repo.fullName)}">${esc(repo.fullName)}</a></td>
            <td><span class="badge ${esc(r.status)}">${esc(STATE_LABEL[r.status] || r.status)}</span></td>
            <td class="num">${fmtNum(repo.stars)}</td>
            <td class="num">${esc(r.site?.hosting || '—')}</td>
            ${featCols.map((f) => {
              const hit = byLabel.get(f);
              if (!hit) return '<td></td>';
              return hit.sources.includes('site')
                ? '<td class="cell-site" title="Seen on the live site">●</td>'
                : '<td class="cell-readme" title="The README says so">○</td>';
            }).join('')}
            <td class="num"><b>${r.features.length}</b></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>
    <div class="legend"><span><b class="cell-site">●</b> seen on the live site</span><span><b class="cell-readme">○</b> the README says so</span></div>`;

  panel.innerHTML = featCols.length ? matrix : '<p class="note">No features spotted yet.</p>';
}

/* ---------- export ---------- */
// One row per live deployment link (matching the table); "All repos" also adds repos without one.
function exportRows() {
  const rows = [];
  for (const repo of sortedRepos()) {
    const r = state.results.get(repo.fullName) || {};
    const base = {
      repository: repo.fullName,
      repo_url: repo.url,
      description: repo.description,
      stars: repo.stars,
      language: repo.language,
      updated: repo.updatedAt,
    };
    const featureCols = (features = []) => ({
      feature_count: features.length,
      features_on_site: features.filter((f) => f.sources.includes('site')).map((f) => f.label).join('; '),
      features_in_readme: features.filter((f) => !f.sources.includes('site')).map((f) => f.label).join('; '),
    });
    const deps = r.deployments || [];
    if (deps.length) {
      for (const d of deps) {
        rows.push({
          ...base,
          status: 'live',
          deployment_url: d.url,
          site_title: d.title,
          hosting: d.hosting,
          ...featureCols(d.features),
          tech_stack: (d.tech || []).map((t) => t.label).join('; '),
          readme_features: (r.claimed || []).join(' | '),
        });
      }
    } else if (state.filter === 'all') {
      rows.push({
        ...base,
        status: r.error ? 'error' : r.status || 'pending',
        deployment_url: r.site?.url || '',
        site_title: '',
        hosting: r.site?.hosting || '',
        ...featureCols(r.features),
        tech_stack: (r.tech || []).map((t) => t.label).join('; '),
        readme_features: (r.claimed || []).join(' | '),
      });
    }
  }
  return rows;
}

function download(name, type, content) {
  const blob = new Blob([content], { type });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const slug = () => state.term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scan';

function exportCsv() {
  const rows = exportRows();
  if (!rows.length) {
    showAlert('There are no rows to download yet. Switch to “All repos” to include repos without a live site.');
    return;
  }
  const cols = Object.keys(rows[0]);
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // avoid spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  download(`deployments-${slug()}.csv`, 'text/csv', [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'));
}

function exportJson() {
  const payload = {
    term: state.term,
    exportedAt: new Date().toISOString(),
    totalMatches: state.total,
    repositories: state.repos.map((repo) => ({ ...repo, analysis: state.results.get(repo.fullName) || null })),
  };
  download(`deployments-${slug()}.json`, 'application/json', JSON.stringify(payload, null, 2));
}

/* ---------- theme & settings ---------- */
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
function currentTheme() {
  return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function refreshTokenDot() {
  $('#tokenDot').hidden = !store.get('ghToken');
}

/* ---------- wire up ---------- */
applyTheme(store.get('theme'));
refreshTokenDot();

$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const term = $('#q').value.trim();
  if (term) runScan(term);
});
$('#suggest').addEventListener('click', (e) => {
  const q = e.target.closest('button')?.dataset.q;
  if (!q) return;
  $('#q').value = q;
  runScan(q);
});
$('#stopBtn').addEventListener('click', stopScan);
$('#clearBtn').addEventListener('click', clearResults);

$('#grid').addEventListener('click', (e) => {
  const copyBtn = e.target.closest('[data-copy]');
  if (copyBtn) return copyText(copyBtn.dataset.copy, copyBtn);
  const detailsBtn = e.target.closest('[data-details]');
  if (detailsBtn) openDetails(detailsBtn.dataset.details);
});
$('#detailsClose').addEventListener('click', () => $('#details').close());
$('#details').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close(); // click on backdrop
});

$$('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    state.tab = tab.dataset.tab;
    $$('.tab').forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    $('#panel-repos').hidden = state.tab !== 'repos';
    $('#panel-landscape').hidden = state.tab !== 'landscape';
    $('#filterSeg').style.visibility = state.tab === 'repos' ? '' : 'hidden';
    $('#sortResults').style.visibility = state.tab === 'repos' ? '' : 'hidden';
    if (state.tab === 'landscape') renderLandscape();
  })
);
function setFilter(filter) {
  state.filter = filter;
  $$('#filterSeg button').forEach((x) => x.classList.toggle('active', x.dataset.filter === filter));
  renderTable();
}
$('#filterSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setFilter(b.dataset.filter);
});
$('#footSummary').addEventListener('click', (e) => {
  if (e.target.closest('[data-show-all]')) setFilter('all');
});
$('#sortResults').addEventListener('change', (e) => {
  state.sort = e.target.value;
  renderTable();
});
$('#csvBtn').addEventListener('click', exportCsv);
$('#jsonBtn').addEventListener('click', exportJson);

$('#themeBtn').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  store.set('theme', next);
});

const dlg = $('#settings');
$('#settingsBtn').addEventListener('click', () => {
  $('#token').value = store.get('ghToken');
  dlg.showModal();
});
$('#saveToken').addEventListener('click', () => {
  store.set('ghToken', $('#token').value.trim());
  refreshTokenDot();
});
$('#clearToken').addEventListener('click', () => {
  $('#token').value = '';
  store.set('ghToken', '');
  refreshTokenDot();
  dlg.close();
});

// Keep the address bar clean: drop any leftover ?q= from older links instead of auto-running it.
if (location.search) history.replaceState(null, '', location.pathname);
