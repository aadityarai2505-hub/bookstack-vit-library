import http from 'node:http';
import { createLibrary } from './library.js';
import { ApiError, fail } from './errors.js';
import { openapi } from './openapi.js';

function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'CONTENT_TYPE', 'Send application/json.');
  }
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 65536) { tooLarge = true; chunks = []; }
      else if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) { reject(new ApiError(413, 'BODY_TOO_LARGE', 'Request body exceeds 64 KB.')); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.')); }
    });
    req.on('error', reject);
  });
}
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
export function createApp(db, { clock } = {}) {
  const lib = createLibrary(db, clock);
  const routes = [
    ['GET', /^\/health$/, false, false, () => [200, { status: 'ok', database: db.prepare('SELECT 1 AS n').get().n === 1 }]],
    ['GET', /^\/openapi\.json$/, false, false, () => [200, openapi]],
    ['GET', /^\/me$/, true, false, ({ actor }) => [200, actor]],
    ['GET', /^\/books$/, false, false, ({ query, actor }) => [200, lib.books(query, actor)]],
    ['POST', /^\/books$/, true, true, ({ actor, body }) => [201, lib.addBook(actor, body)]],
    ['GET', /^\/books\/([^/]+)$/, false, false, ({ actor, parts }) => [200, lib.book(parts[0], actor)]],
    ['PATCH', /^\/books\/([^/]+)$/, true, true, ({ actor, parts, body }) => [200, lib.editBook(actor, parts[0], body)]],
    ['GET', /^\/books\/([^/]+)\/copies$/, true, false, ({ actor, parts }) => [200, { items: lib.copies(actor, parts[0]) }]],
    ['POST', /^\/books\/([^/]+)\/copies$/, true, true, ({ actor, parts, body }) => [201, lib.addCopy(actor, parts[0], body)]],
    ['PATCH', /^\/copies\/([^/]+)$/, true, true, ({ actor, parts, body }) => [200, lib.editCopy(actor, parts[0], body)]],
    ['POST', /^\/loans$/, true, true, ({ actor, body }) => [201, lib.borrow(actor, body)]],
    ['GET', /^\/loans\/([^/]+)$/, true, false, ({ actor, parts }) => [200, lib.getLoan(actor, parts[0])]],
    ['POST', /^\/loans\/([^/]+)\/return$/, true, false, ({ actor, parts }) => [200, lib.returnLoan(actor, parts[0])]],
    ['POST', /^\/loans\/([^/]+)\/renew$/, true, false, ({ actor, parts }) => [200, lib.renew(actor, parts[0])]],
    ['GET', /^\/me\/loans$/, true, false, ({ actor, query }) => [200, lib.loans(actor, query)]],
    ['GET', /^\/staff\/loans$/, true, false, ({ actor, query }) => [200, lib.loans(actor, query, true)]],
    ['GET', /^\/staff\/summary$/, true, false, ({ actor }) => [200, lib.summary(actor)]]
  ];
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const matches = routes.filter(([, pattern]) => pattern.test(pathname));
      const route = matches.find(([method]) => method === req.method);
      if (!route) {
        if (matches.length) {
          res.setHeader('Allow', matches.map(([method]) => method).join(', '));
          fail(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
        }
        fail(404, 'NOT_FOUND', 'Route not found.');
      }
      const [, pattern, needsActor, needsBody, handler] = route;
      const identity = req.headers['x-user-id'];
      const actor = identity ? lib.member(identity) : null;
      if ((identity && !actor) || (needsActor && !actor)) fail(401, 'IDENTITY_REQUIRED', 'Provide a known X-User-Id.');
      let parts;
      try { parts = pathname.match(pattern).slice(1).map(decodeURIComponent); }
      catch { fail(400, 'INVALID_PATH', 'Invalid path encoding.'); }
      const body = needsBody ? await readJson(req) : undefined;
      const [status, result] = handler({ actor, body, parts, query: url.searchParams });
      send(res, status, result);
    } catch (error) {
      if (error instanceof ApiError) send(res, error.status, { error: { code: error.code, message: error.message } });
      else {
        console.error('Request failed:', error);
        send(res, 500, { error: { code: 'INTERNAL', message: 'An unexpected error occurred.' } });
      }
    }
  });
}
