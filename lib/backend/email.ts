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

const CLUB_GREEN = '#15803d';
const CLUB_GREEN_DARK = '#14532d';

const pageWrap = (heading: string, bodyHtml: string): string => `
<!DOCTYPE html>
<html>
  <body style="margin:0; padding:24px; background-color:#f8fafc; font-family:Arial,Helvetica,sans-serif; color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
      <tr>
        <td style="background:${CLUB_GREEN}; padding:20px 28px;">
          <div style="font-size:20px; font-weight:bold; color:#ffffff;">SC Basimbuzi</div>
          <div style="font-size:12px; color:#bbf7d0; margin-top:2px;">Official Receipt &amp; Finance System</div>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <div style="font-size:16px; font-weight:bold; color:${CLUB_GREEN_DARK}; margin-bottom:14px;">${heading}</div>
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="background:#f1f5f9; padding:14px 28px; font-size:11px; color:#64748b; line-height:1.5;">
          This is an automated message from the SC Basimbuzi receipt system
          (basimbuziv1.vercel.app). If you were not expecting it, please ignore it
          and contact the club. Replies reach the club at sc.basimbuzi@gmail.com.
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

const infoTable = (rows: Array<[string, string]>): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows
    .map(
      ([label, value]) => `
      <tr>
        <td style="padding:7px 0; font-size:12px; color:#64748b; width:40%;">${esc(label)}</td>
        <td style="padding:7px 0; font-size:13px; font-weight:bold; color:#0f172a;">${value}</td>
      </tr>`
    )
    .join('')}</table>`;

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
  const heading = isMember ? 'Your member sign-in code' : 'Your staff sign-in code';
  const bodyHtml = `
    <p style="font-size:14px; line-height:1.6; margin:0 0 16px;">
      Use the 6-digit code below to sign in. It expires in 10 minutes and can be used once.
    </p>
    <div style="font-size:34px; font-weight:bold; letter-spacing:8px; color:${CLUB_GREEN_DARK}; background:#f0fdf4; border:1px dashed ${CLUB_GREEN}; border-radius:10px; text-align:center; padding:18px 0; margin-bottom:16px;">${esc(code)}</div>
    <p style="font-size:12px; color:#64748b; line-height:1.6; margin:0;">
      Never share this code. The club will never call or message you asking for it.
    </p>`;
  return sendBrevoEmail({
    to: email,
    subject: `Your SC Basimbuzi sign-in code: ${code}`,
    html: pageWrap(heading, bodyHtml),
    text: [
      'SC Basimbuzi — sign-in code',
      '',
      `Your 6-digit code is: ${code}`,
      'It expires in 10 minutes and can be used once.',
      'Never share this code.'
    ].join('\n'),
    tags: [isMember ? 'member_otp' : 'staff_otp']
  });
};

/** Formatted copy of a receipt (inflow) or expense voucher (outflow). */
export const sendReceiptEmail = async (tx: Transaction): Promise<EmailSendResult> => {
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  const heading = isOutflow ? 'Expense voucher recorded' : 'Your official receipt';
  const title = isOutflow ? `Voucher ${tx.receiptNumber}` : `Receipt ${tx.receiptNumber}`;
  const rows: Array<[string, string]> = [
    [isOutflow ? 'Voucher number' : 'Receipt number', esc(tx.receiptNumber)],
    [isOutflow ? 'Payee' : 'Payer', esc(tx.payerName)],
    ['Amount', formatUgx(tx.amount)],
    ['Date', esc(`${tx.date} ${tx.time || ''}`.trim())],
    ['Category / Purpose', esc(tx.paymentPurpose || tx.category || '—')],
    ['Payment method', esc(tx.paymentMethod || '—')]
  ];
  if (tx.paymentReference) rows.push(['Reference', esc(tx.paymentReference)]);
  if (tx.approvedBy) rows.push(['Approved by', esc(tx.approvedBy)]);
  rows.push(['Issued by', esc(tx.generatedBy || 'SC Basimbuzi')]);

  const note = isOutflow
    ? 'This is a record of an expense paid out by the club. It was saved in the club ledger at the moment of recording.'
    : 'This payment has been recorded in the club ledger. Keep this email as your proof of payment.';

  const bodyHtml = `
    <p style="font-size:14px; line-height:1.6; margin:0 0 16px;">${note}</p>
    ${infoTable(rows)}
    <p style="font-size:12px; color:#64748b; line-height:1.6; margin:16px 0 0;">
      Thank you for supporting SC Basimbuzi.
    </p>`;

  return sendBrevoEmail({
    to: tx.email,
    toName: tx.payerName,
    subject: isOutflow
      ? `SC Basimbuzi expense voucher ${tx.receiptNumber} — ${formatUgx(tx.amount)}`
      : `SC Basimbuzi receipt ${tx.receiptNumber} — ${formatUgx(tx.amount)}`,
    html: pageWrap(heading, bodyHtml),
    text: [
      title,
      ...rows.map(([label, value]) => `${label}: ${value.replace(/<[^>]+>/g, '')}`),
      '',
      note
    ].join('\n'),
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
