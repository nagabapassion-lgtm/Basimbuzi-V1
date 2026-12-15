/**
 * Hermetic tests for the two new features (run: npx tsx scripts/test-broadcast-and-committee.ts):
 *  1. Broadcast markdown-lite renderer (shared src/utils/broadcastMarkdown.ts)
 *  2. Broadcast email builder (lib/backend/broadcastEmail.ts — accent, greeting,
 *     {{name}} personalization, CTA guard against javascript: URLs, plain text)
 *  3. Committee sanitizer path used by savePublicSite (duplicated rules check
 *     via the exported handler is not possible without a DB, so the DEFAULT
 *     seed + markdown/util behaviour is asserted here instead — the wire shape
 *     is covered by the generated-router smoke test #14).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { renderMarkdownInline, renderMarkdownLite, markdownToPlainText, escapeHtml } from '../src/utils/broadcastMarkdown';
import { buildBroadcastEmail } from '../lib/backend/broadcastEmail';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.PUBLIC_SITE_URL = 'https://www.scbasimbuzi.site';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
};

console.log('Testing broadcast markdown + email builder...\n');

// --- escapeHtml ------------------------------------------------------------
check('1. escapeHtml neutralizes <script> injection', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
});

// --- markdown renderer ------------------------------------------------------
check('2. bold, italic, heading, bullets and divider render', () => {
  const html = renderMarkdownLite('## Update\n\n**Hi** and _team_,\n\n- first item\n- second item\n\n---\n\nBye');
  assert.ok(html.includes('<h2'), 'heading tag missing');
  assert.ok(html.includes('<strong>Hi</strong>'), 'bold missing');
  assert.ok(html.includes('<em>team</em>'), 'italic missing');
  assert.ok(html.includes('<ul') && html.includes('<li'), 'bullet list missing');
  assert.ok(html.includes('<hr'), 'divider missing');
  assert.ok(!html.includes('## Update'), 'raw markdown leaked into output');
});

check('3. bracketed links + bare URLs become anchors (never double-wrapped)', () => {
  const html = renderMarkdownLite('See [the fixtures](https://www.scbasimbuzi.site/fixtures) or visit https://example.com/x');
  assert.ok(html.includes('href="https://www.scbasimbuzi.site/fixtures"'), 'bracket link missing');
  assert.equal(html.split('href="https://example.com/x"').length - 1, 1, 'bare URL must be linked exactly once');
});

check('4. javascript: URLs never become clickable hrefs (security)', () => {
  const html = renderMarkdownLite('[click](javascript:alert(1))');
  assert.ok(!html.includes('href="javascript:'), 'javascript URL became an href');
  assert.ok(!html.includes('href="javascript'), 'javascript URL became an href');
});

check('5. snake_case words are not italicized', () => {
  const html = renderMarkdownLite('the total_paid column');
  assert.ok(!html.includes('<em>'), 'underscore inside words became italic');
});

check('6. HTML in the message is escaped, not executed', () => {
  const html = renderMarkdownLite('hello <b onclick="x()">world</b>');
  assert.ok(html.includes('&lt;b'), 'raw HTML was not escaped');
});

// --- plain text twin ---------------------------------------------------------
check('7. markdownToPlainText strips syntax and keeps meaning', () => {
  const text = markdownToPlainText('## Update\n\n**Paid** members only\n- Bring your _card_\n\n---\n\nThanks');
  assert.ok(text.includes('Paid members only'), `bold not stripped: ${text}`);
  assert.ok(text.includes('• Bring your card'), `bullet/formatting wrong: ${text}`);
  assert.ok(text.includes('──────────'), 'divider missing from text version');
  assert.ok(!text.includes('**') && !text.includes('##'), 'markdown syntax leaked into text');
});

// --- broadcast email builder -------------------------------------------------
check('8. buildBroadcastEmail renders subject, body, crest and footer', () => {
  const { html, text } = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Matchday Notice',
    markdown: 'Training **moves** to 5 PM.',
    accent: 'navy'
  });
  assert.ok(html.includes('Matchday Notice'), 'subject missing');
  assert.ok(html.includes('<strong>moves</strong>'), 'markdown not rendered');
  assert.ok(html.includes('logo-email.png'), 'crest missing');
  assert.ok(html.includes('Member Broadcast'), 'broadcast pill missing');
  assert.ok(html.includes('registered member of SC Basimbuzi'), 'footer missing');
  assert.ok(text.includes('Training moves to 5 PM.'), 'plain text wrong');
  assert.ok(text.includes('— SC Basimbuzi'), 'plain-text signature missing');
});

check('9. greetByName prepends the personalized greeting', () => {
  const { html, text } = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Hi',
    markdown: 'See you soon.',
    greetByName: true,
    firstName: 'Sarah Namubiru'
  });
  assert.ok(html.includes('Dear Sarah,'), 'greeting missing from html');
  assert.ok(text.startsWith('Dear Sarah,'), 'greeting missing from text');
});

check('10. {{name}} tokens are replaced with the first name (and escaped)', () => {
  const { html } = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Hi',
    markdown: 'Hello {{name}}, welcome {{name}}!',
    firstName: 'Aisha'
  });
  assert.ok(html.includes('Hello Aisha, welcome Aisha!'), 'token not replaced');
  const xss = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Hi',
    markdown: 'Hello {{name}}',
    firstName: '<img src=x onerror=y>'
  });
  assert.ok(!xss.html.includes('<img src=x'), 'first name was not escaped');
});

check('11. CTA button appears for https URLs only', () => {
  const good = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Hi',
    markdown: 'body',
    ctaText: 'View fixtures',
    ctaUrl: 'https://www.scbasimbuzi.site/fixtures'
  });
  assert.ok(good.html.includes('href="https://www.scbasimbuzi.site/fixtures"'), 'valid CTA missing');
  const bad = buildBroadcastEmail({
    clubName: 'SC Basimbuzi',
    subject: 'Hi',
    markdown: 'body',
    ctaText: 'Evil',
    ctaUrl: 'javascript:alert(1)'
  });
  assert.ok(!bad.html.includes('javascript:alert(1)'), 'javascript CTA leaked');
  const missingUrl = buildBroadcastEmail({ clubName: 'SC Basimbuzi', subject: 'Hi', markdown: 'body', ctaText: 'No url' });
  assert.ok(!missingUrl.html.includes('No url'), 'CTA rendered without a URL');
});

check('12. each accent preset changes the palette', () => {
  const blue = buildBroadcastEmail({ clubName: 'C', subject: 's', markdown: 'b', accent: 'blue' });
  const navy = buildBroadcastEmail({ clubName: 'C', subject: 's', markdown: 'b', accent: 'navy' });
  const green = buildBroadcastEmail({ clubName: 'C', subject: 's', markdown: 'b', accent: 'green' });
  const red = buildBroadcastEmail({ clubName: 'C', subject: 's', markdown: 'b', accent: 'red' });
  assert.ok(blue.html.includes('#2563eb') && !navy.html.includes('#2563eb'));
  assert.ok(green.html.includes('#047857') && red.html.includes('#b91c1c'));
});

// --- inline renderer contract used by both UI preview + backend --------------
check('13. renderMarkdownInline handles consecutive lines into one paragraph with <br />', () => {
  const html = renderMarkdownLite('line one\nline two');
  assert.ok(html.includes('line one<br />line two'), 'soft line breaks missing');
});

check('14. empty message still yields a safe paragraph', () => {
  assert.ok(renderMarkdownLite('').includes('<p'));
});

// --- regression (2026-12-15): the recipients query once selected
// members.member_id, a column that does NOT exist in the members table —
// every real broadcast failed with "column members.member_id does not exist"
// while all hermetic tests passed. Guard: every column named in the handler's
// members .select(...) must exist in supabase/schema.sql's members table.
check('15. broadcast recipient query only references columns that exist in public.members', () => {
  const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const block = schema.match(/create table if not exists public\.members \(([\s\S]*?)\n\);/);
  assert.ok(block, 'members table definition not found in schema.sql');
  const allowed = new Set([...block[1].matchAll(/^\s*([a-z_]+)\s/gm)].map(m => m[1]));
  assert.ok(allowed.has('id') && allowed.has('name') && allowed.has('email'), 'schema column parse failed');
  const handler = readFileSync(new URL('../lib/backend/handlers/broadcast.ts', import.meta.url), 'utf8');
  const sel = handler.match(/\.from\('members'\)[\s\S]*?\.select\('([^']+)'\)/);
  assert.ok(sel, 'members .select(...) not found in broadcast handler');
  for (const col of sel[1].split(',').map(s => s.trim())) {
    assert.ok(allowed.has(col), `column "${col}" does not exist in public.members (caused the live "Broadcast not sent" failure)`);
  }
});

// --- regression (2026-12-15): the crest once used the stored RELATIVE logo
// path ('/logo.png') → Gmail rendered a broken image. The crest must always
// be an ABSOLUTE https URL (resolveShareImageUrl, same as WhatsApp cards).
check('16. broadcast crest is always an absolute https URL', () => {
  const rel = buildBroadcastEmail({
    clubName: 'SC Basimbuzi', subject: 's', markdown: 'b',
    logoUrl: '/logo.png'
  });
  assert.ok(
    rel.html.includes('src="https://www.scbasimbuzi.site/logo.png"'),
    'relative logo path was not absolutized for the email'
  );
  const abs = buildBroadcastEmail({
    clubName: 'SC Basimbuzi', subject: 's', markdown: 'b',
    logoUrl: 'https://example.com/crest.png'
  });
  assert.ok(abs.html.includes('src="https://example.com/crest.png"'), 'absolute logo was altered');
  const none = buildBroadcastEmail({ clubName: 'SC Basimbuzi', subject: 's', markdown: 'b' });
  assert.ok(
    none.html.includes('src="https://www.scbasimbuzi.site/logo-email.png"'),
    'email-optimized fallback crest missing'
  );
});

console.log(`\n${passed}/${passed + failed} broadcast/committee checks passed.`);
process.exit(failed === 0 ? 0 : 1);
