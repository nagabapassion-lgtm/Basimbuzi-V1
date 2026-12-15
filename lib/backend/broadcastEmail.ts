/**
 * Member broadcast email — rendered by the Brevo-only broadcast pipeline.
 *
 * Built from the same visual language as the club's transactional emails
 * (crest header, navy/gold palette) but with an operator-chosen accent so
 * each announcement can be styled in the Broadcast composer. The message
 * body is the shared markdown-lite renderer (src/utils/broadcastMarkdown.ts),
 * so the composer preview and the delivered email are pixel-identical.
 *
 * NOTE — this pipeline is deliberately SEPARATE from sendViaAnyProvider():
 * broadcasts ALWAYS go through Brevo (they can exceed the Gmail relay's daily
 * quota, and transactional emails keep using Apps Script first + fallback).
 */
import { markdownToPlainText, renderMarkdownLite } from '../../src/utils/broadcastMarkdown';
import { resolveShareImageUrl } from './newsShareCard';
import { env } from './env';

export type BroadcastAccent = 'blue' | 'navy' | 'green' | 'red';

const ACCENT_STYLES: Record<BroadcastAccent, { pillBg: string; heading: string; buttonBg: string; rule: string }> = {
  blue: { pillBg: '#2563eb', heading: '#1d4ed8', buttonBg: '#2563eb', rule: '#dbeafe' },
  navy: { pillBg: '#1e2a5e', heading: '#1e2a5e', buttonBg: '#1e2a5e', rule: '#f0b429' },
  green: { pillBg: '#047857', heading: '#047857', buttonBg: '#047857', rule: '#d1fae5' },
  red: { pillBg: '#b91c1c', heading: '#b91c1c', buttonBg: '#b91c1c', rule: '#fee2e2' }
};

export interface BuildBroadcastEmailOptions {
  clubName: string;
  logoUrl?: string;
  subject: string;
  markdown: string;
  accent?: BroadcastAccent;
  /** Prepend "Dear <first name>," to the body. */
  greetByName?: boolean;
  /** Recipient first name (already sanitized upstream). */
  firstName?: string;
  ctaText?: string;
  ctaUrl?: string;
}

const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const FONT = 'font-family:Arial,Helvetica,sans-serif;';

export const buildBroadcastEmail = (opts: BuildBroadcastEmailOptions): { html: string; text: string } => {
  const accent = ACCENT_STYLES[(opts.accent || 'blue') as BroadcastAccent] || ACCENT_STYLES.blue;
  // Email clients have NO website context: a stored RELATIVE logo path (the
  // club's settings.logoUrl is '/logo.png') renders BROKEN in Gmail — this
  // exact bug shipped 2026-12-15. Resolve to an absolute https URL exactly
  // like the WhatsApp share cards do; keep the email-optimized crest as the
  // fallback when no logo is set.
  const crest = opts.logoUrl
    ? resolveShareImageUrl(env.PUBLIC_SITE_URL, opts.logoUrl)
    : `${env.PUBLIC_SITE_URL}/logo-email.png`;
  const club = esc(opts.clubName || 'SC Basimbuzi');

  const firstNameRaw = String(opts.firstName || '').trim().split(/\s+/)[0] || '';
  const firstName = esc(firstNameRaw);

  let bodyHtml = renderMarkdownLite(opts.markdown || '');
  if (opts.greetByName && firstName) {
    bodyHtml = `<p style="margin:0 0 14px; line-height:1.75;">Dear ${firstName},</p>\n${bodyHtml}`;
  }
  // {{name}} tokens anywhere in the message become the recipient's first name.
  bodyHtml = bodyHtml.split('{{name}}').join(firstName || 'member');

  const cta =
    opts.ctaText && opts.ctaUrl && /^https?:\/\//i.test(String(opts.ctaUrl))
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;"><tr>
           <td bgcolor="${accent.buttonBg}" style="border-radius:10px;">
             <a href="${esc(opts.ctaUrl)}" style="display:inline-block; padding:12px 26px; ${FONT} font-size:13px; font-weight:bold; color:#ffffff; text-decoration:none; border-radius:10px;">${esc(opts.ctaText)}</a>
           </td>
         </tr></table>`
      : '';

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(opts.subject)}</title></head>
<body style="margin:0; padding:0; ${FONT} background:#eef1f6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6; padding:26px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px; max-width:100%; background:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #e5e9f2;">
        <tr>
          <td align="center" style="padding:26px 20px 18px; background:#15204a;">
            <img src="${esc(crest)}" alt="${club}" width="52" height="52" style="display:block; border-radius:12px; background:#ffffff; padding:4px; border:1px solid rgba(255,255,255,0.35);" />
            <div style="margin-top:10px; font-size:11px; font-weight:bold; letter-spacing:1px; text-transform:uppercase; color:#ffffff; background:${accent.pillBg}; border-radius:999px; padding:5px 14px; display:inline-block;">Member Broadcast</div>
          </td>
        </tr>
        <tr>
          <td style="padding:26px 30px 10px; color:#1f2937; font-size:14px;">
            <div style="font-size:19px; font-weight:bold; color:${accent.heading}; line-height:1.4; margin:0 0 16px;">${esc(opts.subject)}</div>
            <div style="border-top:2px solid ${accent.rule}; margin:0 0 18px;"></div>
            ${bodyHtml}
            ${cta}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 30px 26px;">
            <div style="border-top:1px solid #edf0f5; padding-top:14px; font-size:11px; color:#64748b; line-height:1.7;">
              You are receiving this message as a registered member of ${club}.<br />
              Reply to this email or contact the club to update your details.
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  const textGreeting = opts.greetByName && firstNameRaw ? `Dear ${firstNameRaw},\n\n` : '';
  const textBody = markdownToPlainText(opts.markdown || '').split('{{name}}').join(firstNameRaw || 'member');
  const ctaTextPlain = opts.ctaText && opts.ctaUrl ? `\n\n${opts.ctaText}: ${opts.ctaUrl}` : '';
  const text = `${textGreeting}${textBody}${ctaTextPlain}\n\n— ${opts.clubName || 'SC Basimbuzi'}`;

  return { html, text };
};
