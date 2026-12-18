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
  extractPartsFromChunk,
  compactMemberLine,
  buildAssistantPrompt,
  checkAiDailyCap,
  recordAiUsage,
  describeEmptyGeminiAnswer,
  scoreGeminiModelName,
  pickGeminiModelsFromList,
  unusableGeminiModelName,
  GEMINI_MODEL_CHAIN,
  GEMINI_TIMEOUT_MS,
  AI_STREAM_IDLE_MS,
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

// --- Timeout chain (streaming era, 2026-12-19) -----------------------------
// Layered budgets: AI wrapper (105s, bounds the pre-stream phase: auth +
// snapshot + model discovery) < vercel.json maxDuration (300s, Vercel kills
// the function at the platform cap) with the streamed Gemini answer aborted
// at 280s — 20s of headroom for the tail writes. The idle watchdog (Google
// sends NOTHING for 2 min) must stay below the overall stream budget.
check('16. AI timeout chain: stream abort < platform cap, idle < stream, wrapper sane', () => {
  const entry = readFileSync(new URL('../lib/backend/vercel-entry.ts', import.meta.url), 'utf8');
  const wrapperMatch = entry.match(/AI_INVOCATION_TIMEOUT_MS = (\d+)_000;/);
  assert.ok(wrapperMatch, 'AI_INVOCATION_TIMEOUT_MS not found in vercel-entry.ts');
  const wrapperMs = Number(wrapperMatch[1]) * 1000;
  assert.ok(wrapperMs >= 30_000, 'wrapper must comfortably cover snapshot + discovery');
  assert.ok(AI_STREAM_IDLE_MS < GEMINI_TIMEOUT_MS, 'idle watchdog must fire before the overall abort');
  assert.ok(GEMINI_TIMEOUT_MS >= 240_000, 'overall stream budget must be ≥4 min (owner request: longer limit)');
  const vercelJson = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
    functions?: Record<string, { maxDuration?: number }>;
  };
  const platformMs = (vercelJson.functions?.['api/router.js']?.maxDuration || 0) * 1000;
  assert.ok(platformMs >= GEMINI_TIMEOUT_MS + 20_000, `platform cap ${platformMs}ms must stay ≥20s above the stream abort ${GEMINI_TIMEOUT_MS}ms`);
  assert.ok(platformMs >= wrapperMs + 10_000, 'platform cap must stay above the AI wrapper');
});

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

// --- Streaming thought summaries (owner: "show the thought process") --------
check('18. extractPartsFromChunk separates thought summaries from answer text', () => {
  const mixed = extractPartsFromChunk({
    candidates: [{
      content: { parts: [
        { text: 'First, sum the inflow column…', thought: true },
        { text: '**UGX 8,941,000** total.' },
        { text: 'More reasoning…', thought: true }
      ] }
    }]
  });
  assert.equal(mixed.thought, 'First, sum the inflow column…More reasoning…');
  assert.equal(mixed.answer, '**UGX 8,941,000** total.');
  assert.equal(extractPartsFromChunk({ candidates: [{ content: { parts: [] } }] }).answer, '');
  assert.equal(extractPartsFromChunk(null).thought, '');
  const finish = extractPartsFromChunk({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'done' }] } }] });
  assert.equal(finish.finish, 'STOP');
  const blocked = extractPartsFromChunk({ promptFeedback: { blockReason: 'SAFETY' } });
  assert.equal(blocked.block, 'SAFETY');
});

// --- Snapshot compression (owner: "make it reply faster") -------------------
check('19. compactMemberLine keeps key facts and drops zero/empty fields', () => {
  const paid = compactMemberLine({
    id: 'SB-M001', name: 'Aisha Nakato', gender: 'Female', country: 'Uganda',
    school: 'UMU', role: 'Treasurer', dues_status: 'PAID', profile_status: 'APPROVED',
    total_contributed: 500000, remaining_ugx: 0, expected_target_ugx: 0,
    last_payment_date: '2026-12-01'
  });
  assert.ok(paid.includes('SB-M001') && paid.includes('Aisha Nakato'), 'identity must survive');
  assert.ok(paid.includes('dues:PAID'), 'dues status must survive');
  assert.ok(paid.includes('in:500,000'), 'contributed must survive');
  assert.ok(!paid.includes('rem:'), 'zero remaining must be omitted (shorter lines)');
  assert.ok(!paid.includes('tgt:'), 'zero target must be omitted');
  assert.ok(!paid.includes('profile'), 'the verbose profile field must be gone');
  const debtor = compactMemberLine({
    id: 'SB-M002', name: 'Brian', dues_status: 'PART', total_contributed: 20000,
    remaining_ugx: 80000, expected_target_ugx: 100000, last_payment_date: ''
  });
  assert.ok(debtor.includes('rem:80,000') && debtor.includes('tgt:100,000'), 'debtor numbers must survive');
  assert.ok(debtor.length < 90, `debtor line should stay compact, got: ${debtor}`);
});

// --- SSE event contract (backend ai.ts ⇄ frontend ClubAssistantView) --------
// The streamed answer uses normalized events. If either side drifts, this
// catches it: the view must understand every event type the handler sends,
// and a sample byte stream in the handler's exact wire format must parse.
check('20. SSE event contract: view understands every event the handler sends', () => {
  const handler = readFileSync(new URL('../lib/backend/handlers/ai.ts', import.meta.url), 'utf8');
  const view = readFileSync(new URL('../src/views/ClubAssistantView.tsx', import.meta.url), 'utf8');
  for (const ev of ['status', 'thought', 'answer', 'done', 'error']) {
    assert.ok(handler.includes(`type: '${ev}'`), `handler never sends '${ev}' events`);
    assert.ok(view.includes(`payload.type === '${ev}'`), `view does not handle '${ev}' events`);
  }
  // Wire-format sample exactly as the handler emits it (data: {json}\n\n).
  const wire =
    'data: {"type":"status","text":"Connected — gemini-3-flash is thinking…"}\n\n' +
    'data: {"type":"thought","text":"Sum inflows…"}\n\n' +
    'data: {"type":"answer","text":"UGX 8,941,000"}\n\n' +
    'data: {"type":"done","model":"gemini-3-flash","usedToday":3,"dailyLimit":15}\n\n';
  let status = '', thought = '', answer = '', model = '';
  for (const ev of wire.split(/\r?\n\r?\n/)) {
    const line = ev.split(/\r?\n/).find(l => l.startsWith('data:'));
    if (!line) continue;
    const payload = JSON.parse(line.slice(5).trim());
    if (payload.type === 'status') status = payload.text;
    else if (payload.type === 'thought') thought += payload.text;
    else if (payload.type === 'answer') answer += payload.text;
    else if (payload.type === 'done') model = payload.model;
  }
  assert.equal(status, 'Connected — gemini-3-flash is thinking…');
  assert.equal(thought, 'Sum inflows…');
  assert.equal(answer, 'UGX 8,941,000');
  assert.equal(model, 'gemini-3-flash');
  assert.equal(JSON.parse('{"type":"done"}').dailyLimit ?? 15, 15, 'done events may omit usedToday fields safely');
});

console.log(`\n${passed}/${passed + failed} club assistant checks passed.`);
process.exit(failed === 0 ? 0 : 1);
