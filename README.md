# GitHub Deployment Finder

Find out which GitHub projects are actually live, what they do, and how they stack up against each other.

Searching GitHub for something like "expense tracker" gets you hundreds of repos. Most were never deployed, and some were deployed once and have since died. A handful are real, working sites. Finding those by hand means opening every repo, hunting through the README for a demo link, clicking it, and hoping it loads.

This tool does that for you. Type a search term, and a few seconds later you'll see which repos have a working site, what features those sites have, and a side-by-side comparison of the whole bunch.

## What happens when you search

For each repo GitHub returns, the app looks in three places for a live site:

- the **website** field on the repo page
- the repo's **deployment history**, which is where Vercel and Netlify report production and preview URLs (needs a GitHub token)
- **links in the README** that point at Vercel, Netlify, Render, Railway, Fly, Firebase, Cloudflare Pages and similar hosts, or that sit next to words like "demo" or "live"
- the repo's **GitHub Pages** site, if it has one

Then it visits each link to see if anything's really there. Sites that load are marked live. Ones behind a login or Vercel's password protection show up as restricted. Dead links, parked domains and "deployment not found" pages are flagged too.

For the sites that work, it reads the page (and its JavaScript, since plenty of these are React or Vue apps with almost nothing in the HTML) and picks out features like logins, search, charts, maps, payments, file export, dark mode and AI. It reads the README's "Features" section as well, and keeps the two apart: ● means it was spotted on the live site, ○ means the README says so but the site didn't confirm it.

Results show up as a table with one row per working link. A repo with a production site and a preview site gets two rows. **View Details** opens everything we found about that repo. The **Landscape** tab compares every repo against every feature.

You can scan 10 repos or turn on **No limit** under Search options. GitHub never returns more than 1,000 results for one search, so that's the ceiling. Big scans take a while, but results appear as they come in.

You can download results as CSV or JSON, and share a scan by sending the link: `/?q=expense+tracker` runs that search as soon as the page opens.

## Putting it on Vercel

There's nothing to install and no build step.

1. Push this folder to a GitHub repo.
2. In Vercel, choose **Add New → Project**, pick the repo, and leave the framework set to **Other**.
3. Add a `GITHUB_TOKEN` environment variable. You can skip it, but GitHub only allows about 10 searches a minute without one, and preview links from deployment history won't be found. A [fine-grained token](https://github.com/settings/personal-access-tokens/new) with no permissions at all is fine.
4. Hit **Deploy**.

If you prefer the command line: `npm i -g vercel`, then `vercel --prod`.

## Running it on your machine

You'll need Node 20 or newer.

```bash
cp .env.example .env    # put your GITHUB_TOKEN in here if you have one
npm run dev             # then open http://localhost:3000
npm test                # quick checks for the detection logic
```

## Where things live

```
public/            the page itself: index.html, app.js, styles.css
api/search.js      searches GitHub
api/analyze.js     finds, checks and reads one repo's live site
lib/extract.js     pulls demo links out of READMEs, parses HTML
lib/features.js    the feature, tech stack and hosting detection rules
lib/net.js         fetches pages safely (won't touch private or internal addresses)
scripts/dev.mjs    a small local server that behaves like Vercel
```

The page runs one search, then checks repos four at a time, which is why results trickle in instead of arriving all at once. It also keeps each serverless call well under Vercel's time limit.

## A word of caution

Feature detection works by spotting keywords and library names, so it's a good hint rather than a guarantee. A site that mentions "login" in its JavaScript might not show you a login page. If a result looks off, the **URLs checked** section on each card shows exactly what was visited.
