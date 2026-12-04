/**
 * Brevo transactional email client for SC Basimbuzi V1.
 *
 * Sends transactional email (OTP sign-in codes, receipt copies) through the
 * Brevo REST API (POST https://api.brevo.com/v3/smtp/email) — direct fetch,
 * no SDK, no extra npm dependencies.
 *
 * All sends are AWAITED inside the request that triggers them: Vercel can
 * freeze a serverless function right after it returns a response, so
 * fire-and-forget would silently lose emails. A 10-second timeout caps the
 * worst case.
 *
 * Feature flag: when BREVO_API_KEY is absent (see lib/backend/env.ts) the
 * handlers keep their pre-Brevo behaviour — OTP codes are shown on screen
 * and receipt creation simply skips the email step. Deleting the env var in
 * Vercel therefore rolls the whole feature back with no code changes.
 *
 * Sender identity: free-mail senders (gmail.com) cannot carry SPF/DKIM/DMARC
 * records, so Brevo transparently rewrites the From address to its own
 * authenticated domain for compliance (Google/Yahoo/Microsoft sender rules).
 * The display NAME ("SC Basimbuzi") and the Reply-To remain ours, and replies
 * still land in sc.basimbuzi@gmail.com. At the club's transactional volume
 * (single digits/day, far below the 5,000/day bulk-sender threshold) this
 * delivers reliably; recipients who get the very first email should mark it
 * "Not spam" once, as the app's own messages already instruct.
 *
 * Templates: table-based layout with inline styles only (email clients strip
 * <style> blocks). Colours are sampled from the club crest — deep navy ring,
 * gold star accents — plus the app's accent blue (#2563eb, src/index.css).
 * The crest logo is loaded from the live site; if a client blocks remote
 * images the badge degrades to a plain white tile with alt text.
 */
import { env } from './env';
import type { Transaction } from '../../src/types';

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const SEND_TIMEOUT_MS = 10_000;

export type EmailFailureReason = 'NOT_CONFIGURED' | 'AUTH' | 'QUOTA' | 'NETWORK' | 'UNKNOWN';

/**
 * NOTE on the discriminant: this repo's tsconfig does NOT enable strict/
 * strictNullChecks, and TypeScript cannot narrow boolean-literal discriminated
 * unions in that mode. String-literal discriminants DO narrow, so the result
 * uses status 'ok' | 'error' instead of a boolean — do not "simplify" this
 * back to a boolean flag.
 */
export type EmailSendResult =
  | { status: 'ok'; messageId: string }
  | { status: 'error'; reason: EmailFailureReason; detail: string };

/** True only when Brevo is wired up (BREVO_API_KEY present in the environment). */
export const isBrevoEnabled = (): boolean => Boolean(env.BREVO_API_KEY);

/** Cheap presence indicator for /api/health — never calls the Brevo API. */
export const brevoStatus = (): 'configured' | 'not_configured' =>
  isBrevoEnabled() ? 'configured' : 'not_configured';

/** HTML-escapes untrusted values before they go into an email template. */
const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatUgx = (amount: unknown): string =>
  `UGX ${Number(amount || 0).toLocaleString('en-US')}`;

// ---------------------------------------------------------------------------
// Branding — crest navy + star gold + app accent blue.
// ---------------------------------------------------------------------------

const APP_URL = 'https://basimbuziv1.vercel.app';
const LOGO_URL = `${APP_URL}/logo.png`;

const BRAND_NAVY = '#1e3a8a';
const BRAND_BLUE = '#2563eb';
const BRAND_BLUE_DARK = '#1d4ed8';
const BRAND_TINT = '#eff6ff';
const BRAND_SOFT = '#dbeafe';
const GOLD = '#f59e0b';
const INK = '#0f172a';
const MUTED = '#64748b';
const HAIRLINE = '#e2e8f0';

/**
 * Shared page shell: navy gradient header with the crest in a white badge,
 * thin gold divider (echoing the crest stars), white body, muted footer.
 */
const pageWrap = (bodyHtml: string): string => `
<!DOCTYPE html>
<html>
  <body style="margin:0; padding:24px; background-color:#f1f5f9; font-family:Arial,Helvetica,sans-serif; color:${INK};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid ${HAIRLINE}; border-radius:12px; overflow:hidden;">
      <tr>
        <td style="background-color:${BRAND_NAVY}; background-image:linear-gradient(135deg, ${BRAND_NAVY} 0%, ${BRAND_BLUE} 100%); padding:20px 28px;">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td style="background:#ffffff; border-radius:10px; padding:6px;">
                <img src="${LOGO_URL}" width="52" height="52" alt="SC Basimbuzi crest" style="display:block; border-radius:6px;" />
              </td>
              <td style="padding-left:14px;">
                <div style="font-size:20px; font-weight:bold; color:#ffffff; letter-spacing:1px;">SC BASIMBUZI</div>
                <div style="font-size:11px; color:#bfdbfe; margin-top:3px;">Official Receipt &amp; Finance System</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="background:${GOLD}; font-size:0; line-height:3px; height:3px;">&nbsp;</td>
      </tr>
      <tr>
        <td style="padding:26px 28px;">
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="background:#f8fafc; padding:14px 28px; border-top:1px solid ${HAIRLINE}; font-size:11px; color:${MUTED}; line-height:1.6;">
          This is an automated message from the SC Basimbuzi receipt system
          (<a href="${APP_URL}" style="color:${BRAND_BLUE}; text-decoration:none;">basimbuziv1.vercel.app</a>).
          If you were not expecting it, please ignore it and contact the club.
          Replies reach the club at sc.basimbuzi@gmail.com.
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

/** Body title row with an optional status pill on the right (e.g. PAID). */
const titleRow = (title: string, pill?: { label: string; bg: string; color: string }): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px;">
    <tr>
      <td style="font-size:16px; font-weight:bold; color:${BRAND_NAVY};">${esc(title)}</td>
      <td align="right">${pill ? `<span style="display:inline-block; font-size:11px; font-weight:bold; letter-spacing:1px; color:${pill.color}; background:${pill.bg}; border-radius:999px; padding:5px 12px;">${esc(pill.label)}</span>` : ''}</td>
    </tr>
  </table>`;

/** Label/value rows with hairline separators; labels small-caps, values right-aligned. */
const infoTable = (rows: Array<[string, string]>): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows
    .map(
      ([label, value]) => `
      <tr>
        <td style="padding:9px 0; border-bottom:1px solid #f1f5f9; font-size:10px; font-weight:bold; letter-spacing:1px; text-transform:uppercase; color:${MUTED}; width:42%;">${esc(label)}</td>
        <td style="padding:9px 0; border-bottom:1px solid #f1f5f9; font-size:13px; font-weight:bold; color:${INK}; text-align:right;">${esc(value)}</td>
      </tr>`
    )
    .join('')}</table>`;

/** Big amount callout in a pale-blue box. */
const amountBox = (label: string, amount: string): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_TINT}; border-radius:10px; margin-bottom:20px;">
    <tr>
      <td style="padding:14px 18px;">
        <div style="font-size:10px; font-weight:bold; letter-spacing:1px; text-transform:uppercase; color:${MUTED}; margin-bottom:4px;">${esc(label)}</div>
        <div style="font-size:26px; font-weight:bold; color:${BRAND_NAVY};">${amount}</div>
      </td>
    </tr>
  </table>`;

/**
 * Row pairs used by both the HTML table (escaped there) and the plain-text
 * fallback (used raw, so an "&" in a purpose never becomes "&amp;").
 */
const receiptRows = (tx: Transaction): Array<[string, string]> => {
  const raw = (value: unknown): string => String(value ?? '');
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  const rows: Array<[string, string]> = [
    [isOutflow ? 'Voucher number' : 'Receipt number', raw(tx.receiptNumber)],
    [isOutflow ? 'Payee' : 'Payer', raw(tx.payerName)],
    ['Date', raw(`${tx.date} ${tx.time || ''}`.trim())],
    ['Category / Purpose', raw(tx.paymentPurpose || tx.category || '—')],
    ['Payment method', raw(tx.paymentMethod || '—')]
  ];
  if (tx.paymentReference) rows.push(['Reference', raw(tx.paymentReference)]);
  if (tx.approvedBy) rows.push(['Approved by', raw(tx.approvedBy)]);
  rows.push(['Issued by', raw(tx.generatedBy || 'SC Basimbuzi')]);
  return rows;
};

const receiptNote = (isOutflow: boolean): string =>
  isOutflow
    ? 'This is a record of an expense paid out by the club. It was saved in the club ledger at the moment of recording.'
    : 'This payment has been recorded in the club ledger. Keep this email as your proof of payment.';

/** HTML body of the OTP sign-in email (staff and member portals). */
export const buildOtpEmailHtml = (code: string, purpose: 'STAFF_LOGIN' | 'MEMBER_LOGIN'): string => {
  const isMember = purpose === 'MEMBER_LOGIN';
  const title = isMember ? 'Your member sign-in code' : 'Your staff sign-in code';
  return pageWrap(`
    ${titleRow(title)}
    <p style="font-size:14px; line-height:1.6; margin:0 0 18px; color:${INK};">
      Use the 6-digit code below to sign in. It expires in <b>10 minutes</b> and can be used once.
    </p>
    <div style="font-size:36px; font-weight:bold; letter-spacing:10px; color:${BRAND_NAVY}; background:${BRAND_TINT}; border:2px solid ${BRAND_BLUE}; border-radius:12px; text-align:center; padding:20px 0; margin-bottom:14px;">${esc(code)}</div>
    <div style="margin-bottom:18px;">
      <span style="display:inline-block; font-size:11px; font-weight:bold; color:${BRAND_BLUE_DARK}; background:${BRAND_SOFT}; border-radius:999px; padding:4px 12px; margin-right:6px;">Expires in 10 minutes</span>
      <span style="display:inline-block; font-size:11px; font-weight:bold; color:${BRAND_BLUE_DARK}; background:${BRAND_SOFT}; border-radius:999px; padding:4px 12px;">One-time use</span>
    </div>
    <p style="font-size:12px; color:${MUTED}; line-height:1.6; margin:0;">
      Never share this code. The club will never call or message you asking for it.
    </p>`);
};

/** Plain-text fallback of the OTP email. */
export const buildOtpEmailText = (code: string): string =>
  [
    'SC Basimbuzi — sign-in code',
    '',
    `Your 6-digit code is: ${code}`,
    'It expires in 10 minutes and can be used once.',
    'Never share this code.'
  ].join('\n');

/** HTML body of the receipt (inflow) / expense voucher (outflow) email. */
export const buildReceiptEmailHtml = (tx: Transaction): string => {
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  const title = isOutflow ? 'Expense voucher recorded' : 'Official receipt';
  const pill = isOutflow
    ? { label: 'RECORDED', bg: '#fef3c7', color: '#b45309' }
    : { label: 'PAID', bg: BRAND_SOFT, color: BRAND_BLUE_DARK };

  return pageWrap(`
    ${titleRow(title, pill)}
    ${amountBox(isOutflow ? 'Amount paid out' : 'Amount received', formatUgx(tx.amount))}
    ${infoTable(receiptRows(tx))}
    <p style="font-size:12px; color:${MUTED}; line-height:1.6; margin:18px 0 0;">${receiptNote(isOutflow)}</p>
    <p style="font-size:12px; color:${MUTED}; line-height:1.6; margin:10px 0 0;">${
      isOutflow
        ? 'Questions about this voucher? Simply reply to this email — it reaches the club treasurer.'
        : `Thank you for supporting <b style="color:${BRAND_NAVY};">SC Basimbuzi</b> — your contribution keeps the team running.`
    }</p>`);
};

/** Plain-text fallback of the receipt / voucher email. */
export const buildReceiptEmailText = (tx: Transaction): string => {
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  const title = isOutflow ? `Voucher ${tx.receiptNumber}` : `Receipt ${tx.receiptNumber}`;
  return [
    title,
    ...receiptRows(tx).map(([label, value]) => `${label}: ${value}`),
    '',
    receiptNote(isOutflow)
  ].join('\n');
};

/**
 * Low-level sender. Maps Brevo/API/network outcomes onto the failure reasons
 * the handlers translate into the UI's existing email_status values.
 */
export const sendBrevoEmail = async (opts: {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  tags?: string[];
}): Promise<EmailSendResult> => {
  const apiKey = env.BREVO_API_KEY;
  if (!apiKey) {
    return { status: 'error', reason: 'NOT_CONFIGURED', detail: 'BREVO_API_KEY is not set' };
  }

  const payload: Record<string, unknown> = {
    sender: { name: env.BREVO_SENDER_NAME, email: env.BREVO_SENDER_EMAIL },
    to: [{ email: opts.to, ...(opts.toName ? { name: opts.toName } : {}) }],
    replyTo: { email: env.BREVO_SENDER_EMAIL },
    subject: opts.subject,
    htmlContent: opts.html,
    textContent: opts.text
  };
  if (opts.tags && opts.tags.length > 0) payload.tags = opts.tags;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      return { status: 'ok', messageId: String(data?.messageId || '') };
    }

    const detail = (await res.text().catch(() => '')).slice(0, 300);
    if (res.status === 401 || res.status === 403) {
      return { status: 'error', reason: 'AUTH', detail: `Brevo rejected the API key (HTTP ${res.status}) ${detail}` };
    }
    if (res.status === 429 || /quota|daily limit|exceeded/i.test(detail)) {
      return { status: 'error', reason: 'QUOTA', detail: `Brevo daily sending limit reached (HTTP ${res.status}) ${detail}` };
    }
    return { status: 'error', reason: 'UNKNOWN', detail: `Brevo HTTP ${res.status} ${detail}` };
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return {
      status: 'error',
      reason: 'NETWORK',
      detail: aborted
        ? `Brevo API did not respond within ${SEND_TIMEOUT_MS / 1000}s`
        : err instanceof Error
          ? err.message
          : String(err)
    };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 6-digit sign-in code email — used for both staff (purpose STAFF_LOGIN) and
 * member-portal (purpose MEMBER_LOGIN) sign-ins.
 */
export const sendOtpEmail = async (
  email: string,
  code: string,
  purpose: 'STAFF_LOGIN' | 'MEMBER_LOGIN'
): Promise<EmailSendResult> => {
  const isMember = purpose === 'MEMBER_LOGIN';
  return sendBrevoEmail({
    to: email,
    subject: `Your SC Basimbuzi sign-in code: ${code}`,
    html: buildOtpEmailHtml(code, purpose),
    text: buildOtpEmailText(code),
    tags: [isMember ? 'member_otp' : 'staff_otp']
  });
};

/** Formatted copy of a receipt (inflow) or expense voucher (outflow). */
export const sendReceiptEmail = async (tx: Transaction): Promise<EmailSendResult> => {
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  return sendBrevoEmail({
    to: tx.email,
    toName: tx.payerName,
    subject: isOutflow
      ? `SC Basimbuzi expense voucher ${tx.receiptNumber} — ${formatUgx(tx.amount)}`
      : `SC Basimbuzi receipt ${tx.receiptNumber} — ${formatUgx(tx.amount)}`,
    html: buildReceiptEmailHtml(tx),
    text: buildReceiptEmailText(tx),
    tags: [isOutflow ? 'expense_voucher' : 'receipt']
  });
};

/** Human-readable failure text for staff-facing error messages. */
export const describeEmailFailure = (reason: EmailFailureReason): string => {
  switch (reason) {
    case 'AUTH':
      return 'the email service rejected its access key';
    case 'QUOTA':
      return 'the daily email limit was reached';
    case 'NETWORK':
      return 'the email service could not be reached';
    case 'NOT_CONFIGURED':
      return 'email sending is not configured';
    default:
      return 'the email service reported an unexpected error';
  }
};
