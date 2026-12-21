// Local dev server that mimics Vercel: serves /public and routes /api/<name> to api/<name>.js.
// Usage: npm run dev   (optional: PORT=4000, GITHUB_TOKEN in .env)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const PORT = Number(process.env.PORT) || 3000;

try {
  const env = await fs.readFile(path.join(root, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^\w-]/g, '');
      const file = path.join(root, 'api', `${name}.js`);
      try {
        await fs.access(file);
      } catch {
        res.statusCode = 404;
        return res.end('Not found');
      }
      try {
        const mod = await import(pathToFileURL(file).href);
        return await mod.default(req, res);
      } catch (err) {
        console.error(err);
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: err.message }));
      }
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(publicDir, rel);
    if (!file.startsWith(publicDir + path.sep)) {
      res.statusCode = 403;
      return res.end('Forbidden');
    }
    try {
      const body = await fs.readFile(file);
      res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end('Not found');
    }
  })
  .listen(PORT, () => {
    console.log(`Repo Finder running at http://localhost:${PORT}`);
    console.log(process.env.GITHUB_TOKEN ? 'Using GITHUB_TOKEN from env.' : 'No GITHUB_TOKEN set (low GitHub rate limits).');
  });
