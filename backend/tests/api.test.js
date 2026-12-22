import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/server.js';

async function startTestServer(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-test-'));
  const dbPath = overrides.dbPath || path.join(tmpDir, 'test.db');
  const app = createApp({ dbPath, serveFrontend: true, ...overrides });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    app,
    dbPath,
    tmpDir,
    baseUrl,
    async request(route, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (options.body !== undefined && typeof options.body !== 'string') {
        headers['Content-Type'] = 'application/json';
        options = { ...options, body: JSON.stringify(options.body) };
      }
      const res = await fetch(`${baseUrl}${route}`, { ...options, headers });
      const text = await res.text();
      let json = null;
      if (text && (res.headers.get('content-type') || '').includes('application/json')) {
        json = JSON.parse(text);
      }
      return { status: res.status, headers: res.headers, text, json };
    },
    async cleanup(removeDir = true) {
      await app.close();
      if (removeDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  };
}

describe('ToDo API integration suite', () => {
  let ctx;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    await ctx.cleanup();
  });

  it('reports healthy status and empty counts initially', async () => {
    const res = await ctx.request('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.status, 'ok');
    assert.equal(res.json.db, 'ok');
    assert.deepEqual(res.json.counts, { total: 0, active: 0, completed: 0 });
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  it('supports full CRUD lifecycle and persists fields properly', async () => {
    const created = await ctx.request('/api/todos', {
      method: 'POST',
      body: {
        title: '  Write architecture docs  ',
        notes: 'Include amd64 and arm64 notes',
        priority: 'high',
        dueDate: '2026-12-30',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.title, 'Write architecture docs');
    assert.equal(created.json.notes, 'Include amd64 and arm64 notes');
    assert.equal(created.json.priority, 'high');
    assert.equal(created.json.dueDate, '2026-12-30');
    assert.equal(created.json.completed, false);

    const id = created.json.id;
    const fetched = await ctx.request(`/api/todos/${id}`);
    assert.equal(fetched.status, 200);
    assert.deepEqual(fetched.json, created.json);

    const patched = await ctx.request(`/api/todos/${id}`, {
      method: 'PATCH',
      body: { completed: true, priority: 'low', dueDate: null },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.completed, true);
    assert.equal(patched.json.priority, 'low');
    assert.equal(patched.json.dueDate, null);
    assert.ok(patched.json.updatedAt >= created.json.updatedAt);

    const deleted = await ctx.request(`/api/todos/${id}`, { method: 'DELETE' });
    assert.equal(deleted.status, 204);

    const missing = await ctx.request(`/api/todos/${id}`);
    assert.equal(missing.status, 404);
  });

  it('rejects invalid payloads, dates, IDs, and query parameters', async () => {
    assert.equal((await ctx.request('/api/todos', { method: 'POST', body: { title: '   ' } })).status, 400);
    assert.equal((await ctx.request('/api/todos', { method: 'POST', body: { title: 'A', priority: 'urgent' } })).status, 400);
    assert.equal((await ctx.request('/api/todos', { method: 'POST', body: { title: 'A', dueDate: '2026-02-30' } })).status, 400);
    assert.equal((await ctx.request('/api/todos', { method: 'POST', body: '{bad json', headers: { 'Content-Type': 'application/json' } })).status, 400);
    assert.equal((await ctx.request('/api/todos/not-a-number')).status, 400);
    assert.equal((await ctx.request('/api/todos/99999', { method: 'PATCH', body: { completed: true } })).status, 404);
    assert.equal((await ctx.request('/api/todos/1', { method: 'PATCH', body: {} })).status, 400);
    assert.equal((await ctx.request('/api/todos?status=unknown')).status, 400);
    assert.equal((await ctx.request('/api/todos?priority=urgent')).status, 400);
    assert.equal((await ctx.request('/api/todos?sort=random')).status, 400);
    assert.equal((await ctx.request('/api/todos', { method: 'DELETE' })).status, 400);
  });

  it('filters, escapes LIKE wildcards, sorts, and clears completed tasks', async () => {
    const a = await ctx.request('/api/todos', {
      method: 'POST',
      body: { title: 'Alpha task', priority: 'low', dueDate: '2026-12-28' },
    });
    const b = await ctx.request('/api/todos', {
      method: 'POST',
      body: { title: 'Beta 100%_done', priority: 'high', dueDate: '2026-12-24' },
    });
    const c = await ctx.request('/api/todos', {
      method: 'POST',
      body: { title: 'Gamma no due', priority: 'medium' },
    });
    await ctx.request(`/api/todos/${a.json.id}`, { method: 'PATCH', body: { completed: true } });

    const active = await ctx.request('/api/todos?status=active');
    assert.equal(active.status, 200);
    assert.equal(active.json.items.length, 2);
    assert.deepEqual(active.json.counts, { total: 3, active: 2, completed: 1 });

    const byPriority = await ctx.request('/api/todos?sort=priority');
    assert.deepEqual(byPriority.json.items.map((x) => x.id), [b.json.id, c.json.id, a.json.id]);

    const byDue = await ctx.request('/api/todos?sort=due');
    assert.deepEqual(byDue.json.items.map((x) => x.id), [b.json.id, a.json.id, c.json.id]);

    // Wildcard characters must match literally, not act as SQL wildcards
    const wildcard = await ctx.request('/api/todos?q=100%25_');
    assert.deepEqual(wildcard.json.items.map((x) => x.id), [b.json.id]);

    // SQL injection attempt is safely parameterized
    const sqli = await ctx.request(`/api/todos?q=${encodeURIComponent("' OR 1=1 --")}`);
    assert.equal(sqli.json.items.length, 0);

    const cleared = await ctx.request('/api/todos?status=completed', { method: 'DELETE' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.deleted, 1);
    assert.deepEqual(cleared.json.counts, { total: 2, active: 2, completed: 0 });
  });

  it('serves frontend assets and blocks path traversal', async () => {
    const html = await ctx.request('/');
    assert.equal(html.status, 200);
    assert.ok(html.text.includes('<h1>Tasks</h1>'));

    const traversal = await new Promise((resolve, reject) => {
      const { port } = ctx.app.server.address();
      const req = http.get(
        { hostname: '127.0.0.1', port, path: '/%2e%2e/backend/src/server.js' },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, body }));
        },
      );
      req.on('error', reject);
    });
    assert.ok(traversal.status === 403 || traversal.status === 404);
    assert.ok(!traversal.body.includes('createApp'));
  });
});

describe('Persistence and API-only mode', () => {
  it('persists tasks across database reopen', async () => {
    const first = await startTestServer({ serveFrontend: false });
    const { dbPath, tmpDir } = first;
    let second = null;
    try {
      const created = await first.request('/api/todos', {
        method: 'POST',
        body: { title: 'Survives restart', priority: 'high' },
      });
      assert.equal(created.status, 201);
      assert.equal((await first.request('/')).status, 404);
      await first.cleanup(false);

      second = await startTestServer({ dbPath, serveFrontend: false });
      const list = await second.request('/api/todos');
      assert.equal(list.status, 200);
      assert.equal(list.json.items.length, 1);
      assert.equal(list.json.items[0].title, 'Survives restart');
    } finally {
      if (second) {
        await second.cleanup(false);
      } else {
        await first.cleanup(false);
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
