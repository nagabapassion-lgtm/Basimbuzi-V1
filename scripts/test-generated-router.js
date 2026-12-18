#!/usr/bin/env node
/**
 * Smoke test for the GENERATED bundle api/router.js — the file Vercel actually
 * runs (Golden rule #1 in AGENTS.md). Run after every `npm run build`:
 *
 *   node scripts/test-generated-router.js   →  15/15 must pass
 *
 * Hermetic: no database is contacted. Every probe exercises the real bundled
 * handler end-to-end (URL parsing, _route rewrite path, routing table, auth
 * guard, input validation) and asserts the response BEFORE any database call
 * would happen (unauthenticated 401s, validation 400s, the always-answerable
 * /api/health, and the 404 fallback).
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:1'; // refused instantly → DB calls fail in ~0ms (hermetic)
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';

// supabase-js/postgrest-js retries rejected fetches 3× with exponential
// backoff (1s+2s+4s ≈ 7s), which would push DB-backed handlers past the
// 8.5s invocation safety net in this hermetic run. Return an immediate,
// NON-retryable HTTP 404 instead — probes assert exactly the responses the
// handlers give when the database says "not there" (default seed content,
// generic cards, guards). Retries for genuine transient 503s stay enabled
// in production (lib/backend/db.ts is untouched).
globalThis.fetch = async () =>
  new Response(JSON.stringify({ code: '404', message: 'hermetic smoke test stub' }), {
    status: 404,
    headers: { 'content-type': 'application/json' }
  });

const path = require('node:path');
const handler = require(path.join(__dirname, '..', 'api', 'router.js')).default;

if (typeof handler !== 'function') {
  console.error('FATAL: api/router.js does not export a default function.');
  process.exit(1);
}

const makeRes = () => {
  const res = {
    statusCode: 0,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; }
  };
  return res;
};

const call = async (method, url, body) => {
  const req = { method, url, headers: { host: 'localhost' }, body };
  const res = makeRes();
  await handler(req, res);
  return res;
};

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`  FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
};

const assert = require('node:assert');

(async () => {
  console.log('Smoke-testing the generated api/router.js bundle...\n');

  await check('1. GET /api/health answers 200 with a JSON body (never hangs)', async () => {
    const res = await call('GET', 'https://localhost/api/health');
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.timestamp);
  });

  await check('2. GET via the Vercel rewrite path (…/api/router?_route=health) answers 200', async () => {
    // vercel.json rewrites /api/(.*) → /api/router?_route=$1, so the function
    // receives req.url = /api/router?_route=health (no 'api/' in the value).
    const res = await call('GET', 'https://localhost/api/router?_route=health');
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
  });

  await check('3. Unknown route returns 404 JSON (not a crash)', async () => {
    const res = await call('GET', 'https://localhost/api/definitely/not/a/route');
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.match(String(res.body.error), /API route not found/);
  });

  await check('4. Legacy no-op routes are GONE: /api/config and /api/gas/invalidate-cache → 404', async () => {
    const a = await call('GET', 'https://localhost/api/config');
    const b = await call('POST', 'https://localhost/api/gas/invalidate-cache');
    assert.equal(a.statusCode, 404);
    assert.equal(b.statusCode, 404);
  });

  await check('5. POST /api/auth/send-otp with an invalid email → 400 validation error', async () => {
    const res = await call('POST', 'https://localhost/api/auth/send-otp', { email: 'not-an-email' });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
  });

  await check('6. POST /api/me/send-code with a placeholder email → 400 (no DB touched)', async () => {
    const res = await call('POST', 'https://localhost/api/me/send-code', { email: 'no-reply@whatsapp.direct' });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
  });

  await check('7. GET /api/historical-transactions without a staff token → 401/403 guard', async () => {
    const res = await call('GET', 'https://localhost/api/historical-transactions');
    assert.ok([401, 403].includes(res.statusCode), `expected 401/403, got ${res.statusCode}`);
    assert.equal(res.body.success, false);
  });

  await check('8. POST /api/transactions/SB-2026-99999/resend without a token → 401/403 (params extracted)', async () => {
    const res = await call('POST', 'https://localhost/api/transactions/SB-2026-99999/resend');
    assert.ok([401, 403].includes(res.statusCode), `expected 401/403, got ${res.statusCode}`);
    assert.equal(res.body.success, false);
  });

  await check('9. DELETE /api/transactions/SB-2026-99999 without a token → 401/403 guard', async () => {
    const res = await call('DELETE', 'https://localhost/api/transactions/SB-2026-99999');
    assert.ok([401, 403].includes(res.statusCode), `expected 401/403, got ${res.statusCode}`);
    assert.equal(res.body.success, false);
  });

  await check('10. GET /api/news-share-card/news-123 → 200 HTML card (logo fallback when DB unreachable)', async () => {
    const res = await call('GET', 'https://localhost/api/news-share-card/news-123');
    assert.equal(res.statusCode, 200, `expected 200, got ${res.statusCode}`);
    assert.match(String(res.headers['Content-Type'] || ''), /text\/html/);
    assert.ok(String(res.body).includes('og:image'), 'card must carry og:image');
    assert.ok(String(res.body).includes('logo.png'), 'DB unreachable → generic card with club logo');
    assert.ok(String(res.body).includes('from=card'), 'human redirect target must carry the loop guard');
  });

  await check('11. GET via rewrite path ?_route=news-share-card/news-123 → same HTML card', async () => {
    const res = await call('GET', 'https://localhost/api/router?_route=news-share-card/news-123');
    assert.equal(res.statusCode, 200, `expected 200, got ${res.statusCode}`);
    assert.match(String(res.headers['Content-Type'] || ''), /text\/html/);
    assert.ok(String(res.body).includes('og:image'), 'card must carry og:image');
  });

  await check('12. POST /api/admin/broadcast/send without a token → 401/403 guard', async () => {
    const res = await call('POST', 'https://localhost/api/admin/broadcast/send', {
      subject: 'Test', body: 'Hello', memberIds: ['x']
    });
    assert.ok([401, 403].includes(res.statusCode), `expected 401/403, got ${res.statusCode}`);
    assert.equal(res.body.success, false);
  });

  await check('13. POST /api/admin/broadcast/preview without a token → 401/403 guard', async () => {
    const res = await call('POST', 'https://localhost/api/admin/broadcast/preview', { memberIds: [] });
    assert.ok([401, 403].includes(res.statusCode), `expected 401/403, got ${res.statusCode}`);
    assert.equal(res.body.success, false);
  });

  await check('14. GET /api/public-site includes the committee roster field (defaults to [])', async () => {
    // The DB is unreachable in this hermetic run → handler falls back to the
    // DEFAULT_PUBLIC_SITE seed, which must expose the new committee array.
    const res = await call('GET', 'https://localhost/api/public-site');
    assert.equal(res.statusCode, 200, `expected 200, got ${res.statusCode}`);
    const content = res.body && res.body.data && res.body.data.content;
    assert.ok(content, 'public-site payload must contain data.content');
    assert.ok(Array.isArray(content.committee), 'content.committee must be an array');
  });

  await check('15. POST /api/admin/ai/ask without a staff token is rejected before anything else', async () => {
    const res = await call('POST', 'https://localhost/api/admin/ai/ask', { question: 'How much did we collect?' });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
  });

  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} smoke checks passed.`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
