import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { openTodoStore } from './db.js';
import {
  parseListQuery,
  parseTodoId,
  validateCreateTodo,
  validateUpdateTodo,
} from './validation.js';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
});

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
});

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(body);
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end();
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Request body exceeds maximum allowed size.');
        err.status = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON in request body.');
        err.status = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (!err.status) err.status = 400;
      reject(err);
    });
  });
}

function serveStaticFile(res, frontendRoot, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 400, { error: 'Malformed URL path.' });
    return;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(frontendRoot, relativePath);

  if (resolved !== frontendRoot && !resolved.startsWith(frontendRoot + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden.' });
    return;
  }

  const target = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : !path.extname(relativePath)
      ? path.join(frontendRoot, 'index.html')
      : null;

  if (!target || !fs.existsSync(target)) {
    sendJson(res, 404, { error: 'Not found.' });
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=3600';

  fs.readFile(target, (err, content) => {
    if (err) {
      sendJson(res, 500, { error: 'Failed to read static asset.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
      'Cache-Control': cacheControl,
      ...SECURITY_HEADERS,
    });
    res.end(content);
  });
}

export function createApp(customConfig = {}) {
  const config = { ...loadConfig(), ...customConfig };
  const store = openTodoStore({ dbPath: config.dbPath, schemaPath: config.schemaPath });
  const frontendRoot = path.resolve(config.frontendDir);
  const canServeFrontend = config.serveFrontend && fs.existsSync(frontendRoot);
  const startedAt = Date.now();

  function corsHeaders() {
    if (!config.allowedOrigin) return {};
    return {
      'Access-Control-Allow-Origin': config.allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const cors = corsHeaders();

    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL.' }, cors);
      return;
    }

    const { pathname, searchParams } = url;

    if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
      sendEmpty(res, 204, cors);
      return;
    }

    try {
      if (pathname === '/api/health' && method === 'GET') {
        const dbOk = store.ping();
        const status = dbOk ? 200 : 503;
        sendJson(
          res,
          status,
          {
            status: dbOk ? 'ok' : 'degraded',
            db: dbOk ? 'ok' : 'error',
            counts: dbOk ? store.getCounts() : null,
            uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          },
          cors,
        );
        return;
      }

      if (pathname === '/api/todos' && method === 'GET') {
        const parsed = parseListQuery(searchParams);
        if (parsed.error) {
          sendJson(res, 400, { error: parsed.error }, cors);
          return;
        }
        sendJson(res, 200, store.list(parsed.value), cors);
        return;
      }

      if (pathname === '/api/todos' && method === 'POST') {
        const body = await readJsonBody(req, config.maxBodyBytes);
        const parsed = validateCreateTodo(body);
        if (parsed.error) {
          sendJson(res, 400, { error: parsed.error }, cors);
          return;
        }
        const created = store.create(parsed.value);
        sendJson(res, 201, created, cors);
        return;
      }

      if (pathname === '/api/todos' && method === 'DELETE') {
        if ((searchParams.get('status') || '').toLowerCase() !== 'completed') {
          sendJson(res, 400, { error: 'Specify ?status=completed to bulk delete completed tasks.' }, cors);
          return;
        }
        sendJson(res, 200, store.clearCompleted(), cors);
        return;
      }

      if (pathname.startsWith('/api/todos/')) {
        const rawId = pathname.slice('/api/todos/'.length);
        const id = parseTodoId(rawId);
        if (id === null) {
          sendJson(res, 400, { error: 'Invalid todo ID.' }, cors);
          return;
        }

        if (method === 'GET') {
          const item = store.getById(id);
          if (!item) {
            sendJson(res, 404, { error: 'Todo not found.' }, cors);
            return;
          }
          sendJson(res, 200, item, cors);
          return;
        }

        if (method === 'PATCH') {
          const body = await readJsonBody(req, config.maxBodyBytes);
          const parsed = validateUpdateTodo(body);
          if (parsed.error) {
            sendJson(res, 400, { error: parsed.error }, cors);
            return;
          }
          const updated = store.update(id, parsed.value);
          if (!updated) {
            sendJson(res, 404, { error: 'Todo not found.' }, cors);
            return;
          }
          sendJson(res, 200, updated, cors);
          return;
        }

        if (method === 'DELETE') {
          const deleted = store.remove(id);
          if (!deleted) {
            sendJson(res, 404, { error: 'Todo not found.' }, cors);
            return;
          }
          sendEmpty(res, 204, cors);
          return;
        }

        sendJson(res, 405, { error: 'Method not allowed.' }, {
          ...cors,
          Allow: 'GET, PATCH, DELETE, OPTIONS',
        });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API route not found.' }, cors);
        return;
      }

      if (canServeFrontend && (method === 'GET' || method === 'HEAD')) {
        serveStaticFile(res, frontendRoot, pathname);
        return;
      }

      sendJson(res, 404, { error: 'Not found.' }, cors);
    } catch (err) {
      if (err && typeof err.status === 'number') {
        sendJson(res, err.status, { error: err.message }, cors);
        return;
      }
      console.error('[server error]', err);
      sendJson(res, 500, { error: 'Internal server error.' }, cors);
    }
  });

  function close() {
    return new Promise((resolve) => {
      server.close(() => {
        store.close();
        resolve();
      });
      server.closeIdleConnections?.();
    });
  }

  return { server, store, config, close };
}

function startCli() {
  const app = createApp();
  const { server, config, close } = app;

  server.listen(config.port, config.host, () => {
    const mode = config.serveFrontend ? 'API + Frontend' : 'API only';
    console.log(`ToDo server (${mode}) listening on http://${config.host}:${config.port}`);
    console.log(`Database: ${config.dbPath}`);
  });

  let shuttingDown = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`Received ${signal}, shutting down gracefully...`);
      close().then(() => process.exit(0));
    });
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  startCli();
}
