// Bulk payer-email classification regression tests.
//
// WHY THIS EXISTS: /api/bootstrap classified every transaction through
// isPlaceholderMemberEmail, which fires one `members` ilike query per email
// (+ two uncached `app_users` queries per miss). As the ledger grew, that was
// 100+ sequential roundtrips per dashboard load — the call outgrew the 8.5 s
// Vercel invocation guard, returned 503, and EVERY device silently fell back
// to its saved offline ledger (the amber "central database cannot be reached"
// banner). The fix loads member + staff emails once (loadPayerEmailContext)
// and decides in memory via isPlaceholderMemberEmailFromContext — these tests
// pin that classifier's semantics to the original per-row behaviour.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { isPlaceholderMemberEmailFromContext } from '../lib/backend/store';
import type { PayerEmailContext } from '../lib/backend/store';

const makeCtx = (): PayerEmailContext => ({
  memberEmails: new Set([
    'member@example.com',
    'MixedCase@Example.com',
    'jotham.itungo@gmail.com'
  ]),
  staffEmails: ['nagabapassion@gmail.com', 'hildanamy7@gmail.com'],
  staffOwners: { 'nagabapassion@gmail.com': 'Passion', 'hildanamy7@gmail.com': 'Hilda' }
});

describe('isPlaceholderMemberEmailFromContext (bulk bootstrap classifier)', () => {
  test('flags empty, malformed and synthetic emails as placeholders', () => {
    const ctx = makeCtx();
    assert.strictEqual(isPlaceholderMemberEmailFromContext('', 'Payer', ctx), true);
    assert.strictEqual(isPlaceholderMemberEmailFromContext(null, 'Payer', ctx), true);
    assert.strictEqual(isPlaceholderMemberEmailFromContext('   ', 'Payer', ctx), true);
    assert.strictEqual(isPlaceholderMemberEmailFromContext('not-an-email', 'Payer', ctx), true);
    assert.strictEqual(isPlaceholderMemberEmailFromContext('no-reply@x.com', 'Payer', ctx), true);
    assert.strictEqual(isPlaceholderMemberEmailFromContext('someone@whatsapp.direct', 'Payer', ctx), true);
  });

  test('keeps real member emails (case-insensitive) untouched', () => {
    const ctx = makeCtx();
    assert.strictEqual(isPlaceholderMemberEmailFromContext('member@example.com', 'Payer', ctx), false);
    assert.strictEqual(
      isPlaceholderMemberEmailFromContext('MIXEDCASE@example.com', 'Payer', ctx),
      false
    );
  });

  test('strips staff emails used as payer emails, keeps self-receipts', () => {
    const ctx = makeCtx();
    // A staff email attributed to a DIFFERENT payer name is a placeholder (strip it).
    assert.strictEqual(
      isPlaceholderMemberEmailFromContext('nagabapassion@gmail.com', 'Jotham Itungo', ctx),
      true
    );
    // The owner paying/receiving in their own name is legitimate.
    assert.strictEqual(
      isPlaceholderMemberEmailFromContext('nagabapassion@gmail.com', 'Passion', ctx),
      false
    );
    // A staff email checked without a payer name is a legitimate direct use.
    assert.strictEqual(isPlaceholderMemberEmailFromContext('nagabapassion@gmail.com', null, ctx), false);
  });

  test('treats an unknown non-staff email as a real payer email', () => {
    const ctx = makeCtx();
    assert.strictEqual(
      isPlaceholderMemberEmailFromContext('ordinary.payer@gmail.com', 'Ordinary Payer', ctx),
      false
    );
  });
});
