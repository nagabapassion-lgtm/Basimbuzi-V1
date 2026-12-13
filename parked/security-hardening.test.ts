/**
 * Tests for the 2026-12-09 security hardening pass.
 *
 * Hermetic: no HTTP calls, no database. Exercises
 * - lib/backend/rate-limit.ts (per-IP+route sliding-window guard)
 * - lib/backend/auth.ts session tokens (sign/verify roundtrip, tamper
 *   rejection, and the derived fallback when SESSION_SECRET is missing).
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test, beforeEach } from 'node:test';
import { guardRate, resetRateLimits, RATE_LIMITS } from '../lib/backend/rate-limit';
import { signToken, verifyToken } from '../lib/backend/auth';
import type { HandlerCtx } from '../lib/backend/types';

const ctxFor = (ip: string): HandlerCtx => ({
  method: 'POST',
  headers: { 'x-forwarded-for': ip },
  query: {},
  params: {},
  body: {}
});

beforeEach(() => {
  resetRateLimits();
});

test('rate limit allows calls under the limit and blocks at the limit', () => {
  const ctx = ctxFor('1.2.3.4');
  const { max, windowMs } = RATE_LIMITS.acceptInvite;
  for (let i = 0; i < max; i++) {
    assert.equal(guardRate(ctx, 'accept-invite', max, windowMs), null, `hit ${i + 1} should pass`);
  }
  const blocked = guardRate(ctx, 'accept-invite', max, windowMs);
  assert.ok(blocked, 'the next call must be blocked');
  assert.equal(blocked.status, 429);
  assert.match(String((blocked.body as { error?: string }).error), /Too many requests/);
});

test('rate limit counts routes and IPs independently', () => {
  const { max, windowMs } = RATE_LIMITS.acceptInvite;
  for (let i = 0; i < max; i++) {
    assert.equal(guardRate(ctxFor('9.9.9.9'), 'accept-invite', max, windowMs), null);
  }
  // Same IP, different route → independent bucket.
  assert.equal(guardRate(ctxFor('9.9.9.9'), 'guest-order', max, windowMs), null);
  // Different IP, same route → independent bucket.
  assert.equal(guardRate(ctxFor('8.8.8.8'), 'accept-invite', max, windowMs), null);
});

test('rate limit frees the caller once the window has elapsed', () => {
  const ctx = ctxFor('5.6.7.8');
  const max = 2;
  const windowMs = 30; // 30 ms — just long enough for a real sleep-free test
  assert.equal(guardRate(ctx, 'otp-send', max, windowMs), null);
  assert.equal(guardRate(ctx, 'otp-send', max, windowMs), null);
  assert.equal(guardRate(ctx, 'otp-send', max, windowMs)?.status, 429);
  const waitUntil = Date.now() + windowMs + 40;
  while (Date.now() < waitUntil) {
    // tiny busy wait — deterministic enough for a 30 ms window
  }
  assert.equal(guardRate(ctx, 'otp-send', max, windowMs), null, 'window elapsed → allowed again');
});

test('x-real-ip is used when x-forwarded-for is absent', () => {
  const ctx: HandlerCtx = {
    method: 'POST',
    headers: { 'x-real-ip': '10.0.0.1' },
    query: {},
    params: {},
    body: {}
  };
  const max = 1;
  assert.equal(guardRate(ctx, 'login', max, 60_000), null);
  assert.equal(guardRate(ctx, 'login', max, 60_000)?.status, 429);
  // ...but a different real IP stays independent.
  const other: HandlerCtx = { ...ctx, headers: { 'x-real-ip': '10.0.0.2' } };
  assert.equal(guardRate(other, 'login', max, 60_000), null);
});

test('session tokens roundtrip and reject tampering', () => {
  const token = signToken({ sub: 'owner@club.example', kind: 'staff', role: 'OWNER' });
  const payload = verifyToken(token);
  assert.ok(payload);
  assert.equal(payload!.kind, 'staff');
  assert.equal(payload!.sub, 'owner@club.example');

  // Flip one character of the body → signature must no longer match.
  const [h, b, s] = token.split('.');
  const flippedBody = b.slice(0, -2) + (b.endsWith('AA') ? 'BB' : 'AA');
  assert.equal(verifyToken(`${h}.${flippedBody}.${s}`), null, 'tampered token rejected');
  // Truncated signature rejected.
  assert.equal(verifyToken(`${h}.${b}.${s.slice(0, 8)}`), null, 'short signature rejected');
  // Expired token rejected.
  const expired = signToken({
    sub: 'owner@club.example',
    kind: 'staff',
    exp: Date.now() - 1000
  } as never);
  assert.equal(verifyToken(expired), null, 'expired token rejected');
});

test('tokens remain verifiable when SESSION_SECRET is missing (derived fallback)', () => {
  const saved = process.env.SESSION_SECRET;
  try {
    delete process.env.SESSION_SECRET;
    const token = signToken({ sub: 'member@club.example', kind: 'member', memberId: 'SB-M-0001' });
    const payload = verifyToken(token);
    assert.ok(payload, 'derived fallback signs and verifies');
    assert.equal(payload!.kind, 'member');

    // A token signed with the OLD public dev constant must NOT verify —
    // that constant was the previous fallback and is public knowledge.
    const oldHmac = crypto
      .createHmac('sha256', 'sc-basimbuzi-dev-session-secret')
      .update(`${token.split('.')[0]}.${token.split('.')[1]}`)
      .digest('base64url');
    const [h, b] = token.split('.');
    assert.notEqual(oldHmac, token.split('.')[2], 'old fallback differs from derived key');
    assert.equal(
      verifyToken(`${h}.${b}.${oldHmac}`),
      null,
      'a token forged with the old public constant is rejected'
    );
  } finally {
    process.env.SESSION_SECRET = saved;
  }
});
