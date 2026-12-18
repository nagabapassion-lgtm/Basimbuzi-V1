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
  describeEmptyGeminiAnswer,
  scoreGeminiModelName,
  pickGeminiModelsFromList,
  unusableGeminiModelName,
  GEMINI_MODEL_CHAIN,
  GEMINI_TIMEOUT_MS,
  AI_DAILY_LIMIT
} from '../lib/backend/handlers/ai';
import { TAB_HASH_MAP } from '../src/tabHash';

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

// --- Model selection (the 2026-12-18 gemini-2.5-flash 404 lesson) -----------
check('11. daily cap stays under Google free-tier RPD (20/day, owner quota table)', () => {
  assert.ok(AI_DAILY_LIMIT > 0 && AI_DAILY_LIMIT <= 18, `AI_DAILY_LIMIT ${AI_DAILY_LIMIT} too high for the ~20/day free tier`);
});

check('12. model scoring prefers newest non-preview flash and rejects junk', () => {
  const s = scoreGeminiModelName;
  assert.ok(s('models/gemini-3-flash') > s('models/gemini-2.5-flash-lite'), 'gemini-3-flash must beat 2.5-flash-lite');
  assert.ok(s('gemini-3-flash') > s('gemini-3-flash-preview'), 'GA model must beat preview variant');
  assert.ok(s('gemini-2.5-flash-lite') > s('gemini-3.1-pro'), 'free flash-lite must beat paid-only pro');
  assert.ok(s('gemini-3.5-flash') > s('gemini-3-flash'), 'newer generation scores higher');
  assert.equal(s('models/gemma-4-31b'), -1, 'gemma must never be picked');
  assert.equal(s('models/gemini-2.5-flash-tts'), -1, 'tts must never be picked');
  assert.equal(s('models/gemini-2.5-flash-image-preview'), -1, 'image must never be picked');
  assert.equal(s('models/gemini-embedding-001'), -1, 'embedding must never be picked');
  assert.equal(s('models/gemini-transcribe-live-1'), -1, 'live must never be picked');
  assert.equal(s(''), -1, 'empty name rejected');
  assert.equal(s('totally-not-a-gemini-model'), -1, 'non-gemini rejected');
});

check('13. pickGeminiModelsFromList filters, sorts and strips the models/ prefix', () => {
  const payload = {
    models: [
      { name: 'models/gemini-3.1-pro', supportedGenerationMethods: ['generateContent', 'countTokens'] },
      { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
      { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemma-4-31b', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-transcribe-live-1', supportedGenerationMethods: ['BidiGenerateContent'] }
    ]
  };
  const out = pickGeminiModelsFromList(payload);
  assert.deepEqual(out, ['gemini-3-flash', 'gemini-2.5-flash-lite', 'gemini-3.1-pro']);
});

check('14. static fallback chain is sane and starts with a current model', () => {
  assert.ok(GEMINI_MODEL_CHAIN.length >= 3, 'chain must have several entries');
  assert.equal(scoreGeminiModelName(GEMINI_MODEL_CHAIN[0]) > 0, true, 'first chain entry must be usable');
  assert.equal(new Set(GEMINI_MODEL_CHAIN).size, GEMINI_MODEL_CHAIN.length, 'chain must not repeat models');
  for (const m of GEMINI_MODEL_CHAIN) {
    assert.equal(unusableGeminiModelName(m), false, `chain entry ${m} must be a text model`);
  }
});

check('15. empty Gemini answers map to friendly, specific messages', () => {
  assert.match(describeEmptyGeminiAnswer({ promptFeedback: { blockReason: 'SAFETY' } }), /blocked this question/);
  assert.match(describeEmptyGeminiAnswer({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), /cut off/);
  assert.match(describeEmptyGeminiAnswer({ candidates: [{ finishReason: 'SAFETY' }] }), /blocked this answer/);
  assert.match(describeEmptyGeminiAnswer({}), /empty answer/);
});

// --- Timeout chain (the 2026-12-19 "40s is still not enough" report) --------
// Layered budgets: Gemini generation clock < AI wrapper budget < vercel.json
// maxDuration (Vercel kills the function at the platform cap and shows an
// opaque error). Each inner layer must stay at least 10s under the outer one.
check('16. AI timeout chain keeps 10s+ margins (gemini clock < wrapper < platform cap)', () => {
  assert.ok(GEMINI_TIMEOUT_MS >= 60_000, `Gemini clock ${GEMINI_TIMEOUT_MS}ms is still too short for thinking + free-tier queuing`);
  const entry = readFileSync(new URL('../lib/backend/vercel-entry.ts', import.meta.url), 'utf8');
  const wrapperMatch = entry.match(/AI_INVOCATION_TIMEOUT_MS = (\d+)_000;/);
  assert.ok(wrapperMatch, 'AI_INVOCATION_TIMEOUT_MS not found in vercel-entry.ts');
  const wrapperMs = Number(wrapperMatch[1]) * 1000;
  assert.ok(wrapperMs >= GEMINI_TIMEOUT_MS + 10_000, `wrapper ${wrapperMs}ms must stay ≥10s above the Gemini clock ${GEMINI_TIMEOUT_MS}ms`);
  const vercelJson = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
    functions?: Record<string, { maxDuration?: number }>;
  };
  const platformSec = vercelJson.functions?.['api/router.js']?.maxDuration || 0;
  assert.ok(platformSec >= wrapperMs / 1000 + 10, `vercel.json maxDuration ${platformSec}s must stay ≥10s above the AI wrapper ${wrapperMs / 1000}s`);
});

// --- Sidebar tab hash map (the "first tap doesn't work" bug, 2026-12-19) ----
// broadcast + assistant were missing from the tab⇄hash map, so the first tap
// on those sidebar tabs bounced back to the dashboard via the hashchange
// handler. Every ActiveTab value must have at least one hash alias.
check('17. TAB_HASH_MAP covers every ActiveTab (no first-tap bounce possible)', () => {
  const typesSrc = readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');
  const union = typesSrc.match(/export type ActiveTab =\s*([\s\S]*?);/);
  assert.ok(union, 'ActiveTab union not found in src/types.ts');
  const tabs = [...union![1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
  assert.ok(tabs.includes('assistant') && tabs.includes('broadcast'), 'ActiveTab parse failed');
  const mappedValues = new Set(Object.values(TAB_HASH_MAP));
  for (const tab of tabs) {
    assert.ok(mappedValues.has(tab as never), `tab "${tab}" has no hash alias in src/tabHash.ts — first tap would bounce back to the dashboard`);
  }
  assert.equal(TAB_HASH_MAP['assistant'], 'assistant');
  assert.equal(TAB_HASH_MAP['broadcast'], 'broadcast');
});

console.log(`\n${passed}/${passed + failed} club assistant checks passed.`);
process.exit(failed === 0 ? 0 : 1);
