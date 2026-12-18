/**
 * Hermetic tests for the Club Assistant (Phase A, read-only AI).
 * Run: npx tsx scripts/test-club-assistant.ts
 *
 * Covers the pure logic of lib/backend/handlers/ai.ts (prompt building, Gemini
 * response extraction, daily cap) AND the schema-column guard — the same class
 * of bug that broke the first broadcast (a .select() naming a column that does
 * not exist in supabase/schema.sql) must be impossible to ship again.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  extractGeminiText,
  buildAssistantPrompt,
  checkAiDailyCap,
  recordAiUsage,
  AI_DAILY_LIMIT
} from '../lib/backend/handlers/ai';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.PUBLIC_SITE_URL = 'https://www.scbasimbuzi.site';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void | Promise<void>) => {
  try {
    const r = fn();
    if (r instanceof Promise) throw new Error('test must be synchronous');
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
};

console.log('Testing Club Assistant (read-only AI)...\n');

// --- Gemini response extraction --------------------------------------------
check('1. extractGeminiText joins candidate parts and trims', () => {
  const out = extractGeminiText({
    candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'world.' }] } }]
  });
  assert.equal(out, 'Hello world.');
});

check('2. extractGeminiText ignores non-text parts and empty payloads', () => {
  assert.equal(extractGeminiText({ candidates: [{ content: { parts: [{ bad: 1 }] } }] }), '');
  assert.equal(extractGeminiText(null), '');
  assert.equal(extractGeminiText({}), '');
});

// --- Prompt building --------------------------------------------------------
check('3. buildAssistantPrompt embeds the question and read-only rules', () => {
  const p = buildAssistantPrompt('How much did we collect?', '=== MEMBERS (0 rows) ===');
  assert.ok(p.user.includes('QUESTION: How much did we collect?'), 'question missing');
  assert.ok(p.user.includes('=== MEMBERS'), 'snapshot missing from user content');
  assert.ok(p.system.includes('READ-ONLY'), 'read-only rule missing');
  assert.ok(p.system.includes('Never invent'), 'no-invention rule missing');
  assert.ok(p.system.includes('UGX'), 'currency rule missing');
});

check('4. prompt never lets the model think it can write', () => {
  const p = buildAssistantPrompt('delete all transactions', 'x');
  assert.ok(p.system.includes('you cannot edit, delete, send or change ANYTHING'.toUpperCase().slice(0, 20)) ||
    /cannot edit, delete/i.test(p.system), 'refusal instruction missing');
});

// --- Daily soft cap ----------------------------------------------------------
check('5. daily cap allows AI_DAILY_LIMIT then blocks, resets next day', () => {
  const email = `owner-${Date.now()}@club.test`;
  const day = '2026-12-18';
  for (let i = 0; i < AI_DAILY_LIMIT; i++) {
    const res = checkAiDailyCap(email, day);
    assert.ok(res.allowed, `blocked too early at usage ${res.used}`);
    recordAiUsage(email, day);
  }
  assert.equal(checkAiDailyCap(email, day).allowed, false, 'must block after the daily limit');
  assert.equal(checkAiDailyCap(email, '2026-12-19').allowed, true, 'must reset on a new day');
  assert.equal(checkAiDailyCap('someone-else@club.test', day).allowed, true, 'other users unaffected');
});

check('6. recordAiUsage counts per day and per user', () => {
  const email = `counter-${Date.now()}@club.test`;
  assert.equal(recordAiUsage(email, '2026-12-18'), 1);
  assert.equal(recordAiUsage(email, '2026-12-18'), 2);
  assert.equal(recordAiUsage(email, '2026-12-19'), 1, 'new day resets the count');
});

// --- Schema-column guard (the members.member_id lesson, generalized) --------
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const handler = readFileSync(new URL('../lib/backend/handlers/ai.ts', import.meta.url), 'utf8');

const schemaColumns = (table: string): Set<string> => {
  const block = schema.match(
    new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`)
  );
  if (!block) throw new Error(`${table} table definition not found in schema.sql`);
  return new Set([...block[1].matchAll(/^\s*([a-z_]+)\s/gm)].map(m => m[1]));
};

const handlerSelectFor = (table: string): string[] => {
  const re = new RegExp(`\\.from\\('${table}'\\)[\\s\\S]*?\\.select\\(\\s*'([^']+)'`);
  const m = handler.match(re);
  if (!m) throw new Error(`no .select(...) found for ${table} in handlers/ai.ts`);
  return m[1].split(',').map(s => s.trim()).filter(Boolean);
};

check('7. members snapshot selects only real public.members columns', () => {
  const allowed = schemaColumns('members');
  assert.ok(allowed.has('id') && allowed.has('dues_status'), 'members schema parse failed');
  for (const col of handlerSelectFor('members')) {
    assert.ok(allowed.has(col), `column "${col}" does not exist in public.members`);
  }
});

check('8. transactions snapshot selects only real public.transactions columns', () => {
  const allowed = schemaColumns('transactions');
  assert.ok(allowed.has('receipt_number') && allowed.has('type'), 'transactions schema parse failed');
  for (const col of handlerSelectFor('transactions')) {
    assert.ok(allowed.has(col), `column "${col}" does not exist in public.transactions`);
  }
});

check('9. merch snapshot selects only real public.merch_orders columns', () => {
  const allowed = schemaColumns('merch_orders');
  assert.ok(allowed.has('item_name') && allowed.has('price_ugx'), 'merch_orders schema parse failed');
  for (const col of handlerSelectFor('merch_orders')) {
    assert.ok(allowed.has(col), `column "${col}" does not exist in public.merch_orders`);
  }
});

check('10. staff secrets and member claim tokens are never selected', () => {
  assert.ok(!handler.includes(".from('app_users'"), 'assistant must never query app_users');
  const selects = ['members', 'transactions', 'merch_orders'].map(t => handlerSelectFor(t).join(', '));
  for (const sel of selects) {
    assert.ok(!sel.includes('claim_token'), 'member claim tokens must never be selected');
    assert.ok(!sel.includes('password'), 'assistant must never touch passwords');
    assert.ok(!sel.includes('token'), 'no token columns may be selected');
  }
});

console.log(`\n${passed}/${passed + failed} club assistant checks passed.`);
process.exit(failed === 0 ? 0 : 1);
