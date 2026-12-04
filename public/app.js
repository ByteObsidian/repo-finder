const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const CONCURRENCY = 4;
const STATE_LABEL = {
  live: 'Live',
  restricted: 'Restricted',
  parked: 'Parked domain',
  down: 'Site down',
  unreachable: 'Unreachable',
  'not-live': 'Not live',
  'no-site': 'No site found',
  error: 'Error',
  pending: 'Checking…',
};

const state = {
  runId: 0,
  running: false,
  term: '',
  total: 0,
  repos: [],
  results: new Map(),
  filter: 'all',
  sort: 'order',
  tab: 'repos',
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
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function statusOf(repo) {
  const r = state.results.get(repo.fullName);
  if (!r) return 'pending';
  if (r.error) return 'error';
  return r.status;
}

/* ---------- scan ---------- */
async function runScan(term) {
  const runId = ++state.runId;
  Object.assign(state, { running: true, term, total: 0, repos: [], results: new Map() });

  const url = new URL(location.href);
  url.searchParams.set('q', term);
  history.replaceState(null, '', url);

  showAlert('');
  $('#empty').hidden = true;
  $('#results').hidden = true;
  setBusy(true);
  setProgress('Searching GitHub…', null);

  let data;
  try {
    const params = new URLSearchParams({
      q: term,
      sort: $('#sort').value,
      limit: $('#limit').value,
      language: $('#language').value.trim(),
      readme: $('#inReadme').checked ? '1' : '0',
      archived: $('#hideArchived').checked ? '0' : '1',
      forks: $('#hideForks').checked ? '0' : '1',
    });
    data = await api(`/api/search?${params}`);
  } catch (err) {
    if (runId !== state.runId) return;
    finish(runId);
    showAlert(err.message);
    $('#empty').hidden = false;
    return;
  }
  if (runId !== state.runId) return;

  state.total = data.total;
  state.repos = data.repos.map((r, i) => ({ ...r, order: i }));
  $('#results').hidden = false;

  if (!state.repos.length) {
    finish(runId);
    renderAll();
    $('#grid').innerHTML = `<p class="note">Nothing on GitHub matched “${esc(term)}”. Try fewer or broader words, or turn on “Also match README text” under Search options.</p>`;
    return;
  }

  renderAll();
  let done = 0;
  const queue = [...state.repos];
  setProgress(`Found ${state.repos.length} repos. Visiting their sites… 0 / ${state.repos.length}`, 0);

  const worker = async () => {
    while (queue.length && runId === state.runId) {
      const repo = queue.shift();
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
      setProgress(`Found ${state.repos.length} repos. Visiting their sites… ${done} / ${state.repos.length}`, done / state.repos.length);
      updateCard(repo);
      renderStats();
      if (state.tab === 'landscape') renderLandscape();
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (runId === state.runId) {
    finish(runId);
    renderAll();
  }
}

function finish(runId) {
  if (runId !== state.runId) return;
  state.running = false;
  setBusy(false);
  $('#progress').hidden = true;
}

function stopScan() {
  state.runId++;
  state.running = false;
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
  $('#progressBar').style.width = fraction === null ? '' : `${Math.round(fraction * 100)}%`;
}

function showAlert(msg) {
  const el = $('#alert');
  el.hidden = !msg;
  el.textContent = msg;
}

/* ---------- rendering ---------- */
function renderAll() {
  renderStats();
  renderGrid();
  if (state.tab === 'landscape') renderLandscape();
}

function counts() {
  const c = { scanned: 0, live: 0, restricted: 0, other: 0 };
  for (const repo of state.repos) {
    const s = statusOf(repo);
    if (s === 'pending') continue;
    c.scanned++;
    if (s === 'live') c.live++;
    else if (s === 'restricted') c.restricted++;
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
    <div class="stat live"><div class="n">${c.live}</div><div class="l">Live sites${c.scanned ? ` · ${pct}%` : ''}</div></div>
    <div class="stat warn"><div class="n">${c.restricted}</div><div class="l">Restricted (login / protected)</div></div>
    <div class="stat"><div class="n">${c.other}</div><div class="l">No working site</div></div>`;
}

function visibleRepos() {
  let list = state.repos.filter((repo) => {
    const s = statusOf(repo);
    if (state.filter === 'live') return s === 'live';
    if (state.filter === 'other') return s !== 'live' && s !== 'pending';
    return true;
  });
  const feats = (r) => state.results.get(r.fullName)?.features?.length || 0;
  const sorters = {
    order: (a, b) => a.order - b.order,
    stars: (a, b) => b.stars - a.stars,
    features: (a, b) => feats(b) - feats(a) || b.stars - a.stars,
    updated: (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
  };
  return list.sort(sorters[state.sort] || sorters.order);
}

function renderGrid() {
  const list = visibleRepos();
  $('#grid').innerHTML = list.length
    ? list.map(cardHtml).join('')
    : `<p class="note">${state.running ? 'Nothing here yet. Still scanning…' : 'No repositories match this filter.'}</p>`;
}

function updateCard(repo) {
  const el = document.querySelector(`[data-repo="${CSS.escape(repo.fullName)}"]`);
  const matchesFilter = visibleRepos().some((r) => r.fullName === repo.fullName);
  if (state.filter !== 'all' || state.sort === 'features') return renderGrid();
  if (el && matchesFilter) el.outerHTML = cardHtml(repo);
  else renderGrid();
}

function featureChips(features) {
  return features
    .map((f) => {
      const onSite = f.sources.includes('site');
      return `<span class="chip feat ${onSite ? 'site' : ''}" title="${onSite ? 'Seen on live site' : 'Claimed in README'}${f.sources.length > 1 ? ' + README' : ''}"><b class="src ${onSite ? 'site' : 'readme'}">${onSite ? '●' : '○'}</b>${esc(f.label)}</span>`;
    })
    .join('');
}

function cardHtml(repo) {
  const s = statusOf(repo);
  const r = state.results.get(repo.fullName);
  const [owner, name] = repo.fullName.split('/');

  const meta = [
    `<span title="Stars">★ ${fmtNum(repo.stars)}</span>`,
    repo.language && `<span>${esc(repo.language)}</span>`,
    repo.updatedAt && `<span title="${esc(repo.updatedAt)}">Updated ${timeAgo(repo.updatedAt)}</span>`,
    repo.license && `<span>${esc(repo.license)}</span>`,
    repo.archived && `<span>Archived</span>`,
  ].filter(Boolean).join('');

  let body = '';
  if (s === 'pending') {
    body = `<div class="skeleton" style="width:70%"></div><div class="skeleton" style="width:45%"></div>`;
  } else if (s === 'error') {
    body = `<p class="note">Couldn't analyze: ${esc(r.error)}</p>`;
  } else {
    if (r.site && (s === 'live' || s === 'restricted')) {
      const ico = r.site.favicon
        ? `<img src="${safeHref(r.site.favicon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'fallback-ico'}))">`
        : `<span class="fallback-ico"></span>`;
      body += `<a class="site" href="${safeHref(r.site.url)}" target="_blank" rel="noopener noreferrer">
          ${ico}
          <span class="site-body">
            <span class="site-title">${esc(r.site.title || hostOf(r.site.url))}</span>
            <span class="site-url">${esc(hostOf(r.site.url))}${r.site.hosting ? ` · ${esc(r.site.hosting)}` : ''}</span>
          </span></a>`;
      if (s === 'restricted') body += `<p class="note">This site is up, but it wants a login before showing anything, so the features below come from the README.</p>`;
    } else if (s === 'no-site') {
      body += `<p class="note">We couldn't find a website, demo link or GitHub Pages site for this one.</p>`;
    } else {
      body += `<p class="note">${r.checked.length === 1 ? 'We found a link, but it' : `We tried ${r.checked.length} links, but none of them`} led to a working site.</p>`;
    }

    if (r.features.length) {
      body += `<div class="chips"><span class="chips-label">Features</span>${featureChips(r.features)}</div>`;
    }
    if (r.tech.length) {
      body += `<div class="chips"><span class="chips-label">Stack</span>${r.tech.map((t) => `<span class="chip tech">${esc(t.label)}</span>`).join('')}</div>`;
    }
    if (r.claimed.length) {
      body += `<details><summary>Features listed in README (${r.claimed.length})</summary><ul>${r.claimed.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>`;
    }
    if (r.checked.length) {
      body += `<details><summary>URLs checked (${r.checked.length})</summary><ul class="checked-list">${r.checked
        .map((c) => `<li><span class="st ${esc(c.state)}">${esc(c.httpStatus ?? c.state)}</span><a href="${safeHref(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.url.replace(/^https?:\/\//, ''))}</a> <span class="muted">(${esc(c.source)})</span></li>`)
        .join('')}</ul></details>`;
    }
  }

  return `<article class="card ${s === 'live' ? 'is-live' : ''}" data-repo="${esc(repo.fullName)}">
      <div class="card-head">
        <a class="repo-name" href="${safeHref(repo.url)}" target="_blank" rel="noopener noreferrer">
          ${repo.avatar ? `<img src="${safeHref(repo.avatar + '&s=40')}" alt="" loading="lazy">` : ''}
          <span><span class="owner">${esc(owner)} /</span> ${esc(name)}</span>
        </a>
        <span class="badge ${esc(s)} ${s === 'pending' ? 'pending' : ''}">${esc(STATE_LABEL[s] || s)}</span>
      </div>
      ${repo.description ? `<p class="desc">${esc(repo.description)}</p>` : ''}
      <div class="meta">${meta}</div>
      ${body}
    </article>`;
}

/* ---------- landscape ---------- */
function analyzed() {
  return state.repos
    .map((repo) => ({ repo, r: state.results.get(repo.fullName) }))
    .filter((x) => x.r && !x.r.error);
}

function hbars(entries, total) {
  if (!entries.length) return '<p class="note">Nothing yet.</p>';
  const max = Math.max(...entries.map((e) => e[1]));
  return entries
    .map(([name, n]) => `<div class="hbar"><span class="name" title="${esc(name)}">${esc(name)}</span><span class="track"><span class="fill" style="width:${(n / max) * 100}%"></span></span><span class="val">${total ? `${Math.round((n / total) * 100)}%` : n}</span></div>`)
    .join('');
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
    panel.innerHTML = `<p class="note">${state.running ? 'Results will appear here as repositories are analyzed…' : 'No analyzed repositories yet.'}</p>`;
    return;
  }
  const live = all.filter((x) => x.r.status === 'live');
  const base = live.length ? live : all;
  const baseLabel = live.length ? `${live.length} live site${live.length === 1 ? '' : 's'}` : `${all.length} analyzed repos (none live)`;

  const featTally = tally(base, (x) => x.r.features.map((f) => f.label));
  const techTally = tally(base, (x) => x.r.tech.map((t) => t.label)).slice(0, 10);
  const hostTally = tally(live, (x) => [x.r.site?.hosting || 'Unknown']);

  // Insights
  const insights = [];
  insights.push(`<b>${live.length}</b> of ${all.length} analyzed repositories have a working live site.`);
  if (hostTally[0]) insights.push(`Most live sites are hosted on <b>${esc(hostTally[0][0])}</b> (${hostTally[0][1]}).`);
  if (featTally[0]) insights.push(`Most common feature: <b>${esc(featTally[0][0])}</b> (${Math.round((featTally[0][1] / base.length) * 100)}% of ${live.length ? 'live sites' : 'repos'}).`);
  const rare = featTally.filter(([, n]) => n === 1).map(([f]) => {
    const owner = base.find((x) => x.r.features.some((ff) => ff.label === f));
    return `${esc(f)} <span class="muted">(${esc(owner.repo.name)})</span>`;
  });
  if (rare.length && base.length > 2) insights.push(`Only one project has: ${rare.slice(0, 5).join(', ')}.`);
  const richest = [...base].sort((a, b) => b.r.features.length - a.r.features.length)[0];
  if (richest?.r.features.length) insights.push(`Most feature-rich: <a href="${safeHref(richest.r.site?.url || richest.repo.url)}" target="_blank" rel="noopener noreferrer">${esc(richest.repo.fullName)}</a> with ${richest.r.features.length} features.`);
  const top = [...live].sort((a, b) => b.repo.stars - a.repo.stars)[0];
  if (top) insights.push(`Most-starred live project: <b>${esc(top.repo.fullName)}</b> (★ ${fmtNum(top.repo.stars)}).`);

  // Matrix: rows = repos (live first), columns = features present anywhere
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
                ? '<td class="cell-site" title="Seen on live site">●</td>'
                : '<td class="cell-readme" title="Claimed in README">○</td>';
            }).join('')}
            <td class="num"><b>${r.features.length}</b></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>
    <div class="legend"><span><b class="cell-site">●</b> seen on the live site</span><span><b class="cell-readme">○</b> claimed in README only</span></div>`;

  panel.innerHTML = `
    <div class="land-grid">
      <div class="box"><h3>Feature coverage</h3><p class="sub">Share of ${baseLabel}</p>${hbars(featTally.slice(0, 12), base.length)}</div>
      <div class="box"><h3>Tech stack</h3><p class="sub">Share of ${baseLabel}</p>${hbars(techTally, base.length)}</div>
      <div class="box"><h3>Key insights</h3><p class="sub">${state.running ? 'Updating as the scan runs' : 'Across this scan'}</p><ul class="insights">${insights.map((i) => `<li>${i}</li>`).join('')}</ul>
        ${hostTally.length ? `<h3 style="margin-top:18px">Hosting</h3><p class="sub">Live sites by platform</p>${hbars(hostTally.slice(0, 6), 0)}` : ''}
      </div>
    </div>
    <h3 style="margin:0 0 10px">Comparison matrix</h3>
    ${featCols.length ? matrix : '<p class="note">No features detected yet.</p>'}`;
}

/* ---------- export ---------- */
function exportRows() {
  return state.repos.map((repo) => {
    const r = state.results.get(repo.fullName) || {};
    return {
      repository: repo.fullName,
      repo_url: repo.url,
      description: repo.description,
      stars: repo.stars,
      language: repo.language,
      updated: repo.updatedAt,
      status: r.error ? 'error' : r.status || 'pending',
      live_url: r.site?.url || '',
      site_title: r.site?.title || '',
      hosting: r.site?.hosting || '',
      features_on_site: (r.features || []).filter((f) => f.sources.includes('site')).map((f) => f.label).join('; '),
      features_in_readme: (r.features || []).filter((f) => !f.sources.includes('site')).map((f) => f.label).join('; '),
      tech_stack: (r.tech || []).map((t) => t.label).join('; '),
      readme_features: (r.claimed || []).join(' | '),
    };
  });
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
  if (!rows.length) return;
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
$('#filterSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.filter = b.dataset.filter;
  $$('#filterSeg button').forEach((x) => x.classList.toggle('active', x === b));
  renderGrid();
});
$('#sortResults').addEventListener('change', (e) => {
  state.sort = e.target.value;
  renderGrid();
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

// Shareable links: /?q=expense+tracker runs the scan on load.
const initial = new URLSearchParams(location.search).get('q');
if (initial) {
  $('#q').value = initial;
  runScan(initial);
}
