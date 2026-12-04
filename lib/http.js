// Small helpers that work both on Vercel's Node runtime and the local dev server.

export function getParams(req) {
  return new URL(req.url, 'http://localhost').searchParams;
}

export function sendJson(res, status, body, { cache = false } = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    cache && status === 200 ? 's-maxage=600, stale-while-revalidate=3600' : 'no-store'
  );
  res.end(JSON.stringify(body));
}

export function allowMethods(req, res, methods = ['GET']) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  sendJson(res, 405, { error: `Method ${req.method} not allowed` });
  return false;
}
