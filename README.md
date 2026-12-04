# GitHub Deployment Finder

> Automated live site finder, feature intelligence & landscape comparison.

Type a search term (for example `mplads` or `expense tracker`) and the app will:

1. **Search** GitHub repositories for that term.
2. **Find live deployments** for each repo by checking its homepage field, demo links in the README (on Vercel, Netlify, GitHub Pages, Render, Railway, Fly, Firebase, Cloudflare Pages and similar hosts, or links labelled "demo" or "live"), and its GitHub Pages site.
3. **Verify** each candidate URL. It's marked **Live**, **Restricted** (401/403, for example Vercel deployment protection), **Parked**, **Down** or **Unreachable**.
4. **Extract features** from the live site (page markup plus its JS bundles, so client-rendered apps work too) and from the README: auth, search, dashboards, charts, maps, payments, export, AI, PWA, dark mode and more. It also lists the tech stack and hosting platform.
5. **Compare the landscape**: feature coverage, tech stack, hosting breakdown, key insights, and a repo × feature matrix.

Results can be exported as CSV or JSON. Scans are shareable: `https://your-app.vercel.app/?q=expense+tracker` runs the scan on page load.

## Deploy to Vercel

There's no build step and there are no dependencies.

1. Push this folder to a GitHub repository.
2. In Vercel, click **Add New → Project** and import the repository. Leave the framework preset as **Other**. `vercel.json` already sets the output directory to `public/`.
3. Under **Settings → Environment Variables**, add `GITHUB_TOKEN`. It's optional but strongly recommended. A [fine-grained token](https://github.com/settings/personal-access-tokens/new) with **no permissions** is enough; it raises GitHub search limits from 10 to 30 a minute and API limits from 60 to 5,000 an hour.
4. Click **Deploy**.

Or deploy from the CLI:

```bash
npm i -g vercel
vercel          # preview
vercel --prod   # production
```

## Run locally

```bash
cp .env.example .env    # optionally add GITHUB_TOKEN
npm run dev             # http://localhost:3000
npm test                # offline checks for the detection logic
```

Requires Node 20 or later.

## How it works

```
public/            static frontend (index.html, app.js, styles.css)
api/search.js      GET /api/search?q=term&sort=&limit=&language=&readme=1&archived=0&forks=0
api/analyze.js     GET /api/analyze?repo=owner/name&branch=&homepage=&pages=1
lib/github.js      GitHub search + README fetch (raw.githubusercontent first, no API quota)
lib/extract.js     candidate URL extraction, HTML parsing, README "Features" section
lib/features.js    feature / tech / hosting detection and live-state classification
lib/net.js         safe fetch: blocks private IPs, checks every redirect hop, time and size limits
scripts/dev.mjs    local server that mimics Vercel routing
```

The browser runs one search, then analyzes repositories four at a time, so results stream in and every serverless call stays short. Successful responses are cached at Vercel's edge for 10 minutes.

**Feature legend:** ● seen on the live site · ○ claimed in the README only. Detection is keyword-based, so treat it as a strong hint, not proof.
