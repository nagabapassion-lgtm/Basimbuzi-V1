/**
 * Broadcast message markdown — ONE tiny formatter shared by the admin
 * Broadcast composer (live preview in src/views/BroadcastView.tsx) and the
 * backend email renderer (lib/backend/broadcastEmail.ts), so what the sender
 * previews is EXACTLY what members receive.
 *
 * Pure file (no imports, no DOM/node APIs) — safe to import from lib/backend/
 * under the backend contract rule.
 *
 * Grammar (documented in the composer UI):
 *   ## Heading            → section heading
 *   **bold**              → strong
 *   _italic_              → em
 *   [label](https://...)  → link (https/http only)
 *   bare https:// URLs    → auto-linked
 *   - item                → bullet list (consecutive lines)
 *   ---                   → divider
 *   blank line            → paragraph break
 */

export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Inline pass: bold, italic, [label](url) links and bare https URLs. */
export const renderMarkdownInline = (rawLine: string): string => {
  // 1. Escape everything first — the syntax markers below survive escaping.
  let out = escapeHtml(rawLine);

  // 2. Bracketed links are rendered immediately and parked in placeholders so
  //    the bare-URL pass can never re-match the href we just produced.
  const parked: string[] = [];
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_m, label: string, url: string) => {
    parked.push(`<a href="${url}" style="color:#1d4ed8; text-decoration:underline;">${label}</a>`);
    return `\u0000${parked.length - 1}\u0000`;
  });

  // 3. Bare URLs → links (never inside a parked placeholder).
  out = out.replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]+)/gi, (_m, pre: string, url: string) => {
    return `${pre}<a href="${url}" style="color:#1d4ed8; text-decoration:underline;">${url}</a>`;
  });

  // 4. Bold / italic.
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^A-Za-z0-9_])_([^_]+)_(?![A-Za-z0-9_])/g, '$1<em>$2</em>');

  // 5. Restore parked links.
  out = out.replace(/\u0000(\d+)\u0000/g, (_m, idx: string) => parked[Number(idx)] ?? '');
  return out;
};

/** Block pass: headings, bullet lists, dividers, paragraphs. */
export const renderMarkdownLite = (markdown: string): string => {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push(
        `<p style="margin:0 0 14px; line-height:1.75;">${paragraph.map(renderMarkdownInline).join('<br />')}</p>`
      );
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length > 0) {
      blocks.push(
        `<ul style="margin:0 0 14px; padding-left:22px;">${list
          .map(item => `<li style="margin:0 0 6px; line-height:1.6;">${renderMarkdownInline(item)}</li>`)
          .join('')}</ul>`
      );
      list = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      flushParagraph();
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      flushList();
      flushParagraph();
      blocks.push('<hr style="border:none; border-top:1px solid #e2e8f0; margin:18px 0;" />');
      continue;
    }
    const heading = trimmed.match(/^#{2,3}\s+(.*)$/);
    if (heading) {
      flushList();
      flushParagraph();
      blocks.push(
        `<h2 style="margin:18px 0 8px; font-size:17px; line-height:1.4;">${renderMarkdownInline(heading[1])}</h2>`
      );
      continue;
    }
    const bullet = trimmed.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      list.push(bullet[1]);
      continue;
    }
    flushList();
    paragraph.push(trimmed);
  }
  flushList();
  flushParagraph();

  return blocks.join('\n') || '<p style="margin:0;"></p>';
};

/** Plain-text twin of renderMarkdownLite (used as the email textContent). */
export const markdownToPlainText = (markdown: string): string => {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^---+$/.test(trimmed)) {
      out.push('──────────');
      continue;
    }
    let text = trimmed
      .replace(/^#{2,3}\s+/, '')
      .replace(/^[-*]\s+/, '• ')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1 ($2)');
    text = text
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(^|[^A-Za-z0-9_])_([^_]+)_(?![A-Za-z0-9_])/g, '$1$2');
    out.push(text);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
