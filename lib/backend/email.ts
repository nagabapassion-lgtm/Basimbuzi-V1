/**
 * Transactional email for SC Basimbuzi V1 — two transports, one dispatcher.
 *
 * PRIMARY — Apps Script Gmail relay (`sendViaAppsScript`): a tiny script
 * hosted in the club's own Gmail account (script.google.com, see
 * EMAIL-RELAY-GUIDE.md) that calls MailApp.sendEmail(). Emails genuinely come
 * FROM the club's Gmail address (e.g. sc.basimbuzi1925@gmail.com) with the
 * "SC Basimbuzi" display name — no third-party From rewriting. Free Gmail
 * allows ~100 email recipients/day.
 *
 * STANDBY — Brevo (`sendBrevoEmail`, API v3, POST
 * https://api.brevo.com/v3/smtp/email): kept configured as the automatic
 * fallback and for days that exceed Gmail's quota (Brevo free plan: 300
 * emails/day). NOTE: Brevo rewrites the From address to its own authenticated
 * domain for free-mail senders (Google/Yahoo/Microsoft sender rules —
 * gmail.com cannot carry SPF/DKIM/DMARC records); the display NAME and the
 * Reply-To remain ours. That trade-off is exactly why Brevo is the standby,
 * not the primary.
 *
 * Route selection lives in `chooseEmailRoute()` (env EMAIL_PROVIDER, with
 * auto-detect; see lib/backend/env.ts). `sendViaAnyProvider()` sends via the
 * primary and, when EMAIL_FALLBACK is on (default), automatically retries via
 * the other configured provider on any failure — so a Gmail quota hit or an
 * Apps Script hiccup never loses an email.
 *
 * All sends are AWAITED inside the request that triggers them: Vercel can
 * freeze a serverless function right after it returns a response, so
 * fire-and-forget would silently lose emails. Timeouts: 15s for the relay
 * (Apps Script cold starts can be slow), 10s for Brevo.
 *
 * Feature flag: when NEITHER provider is configured the handlers keep their
 * pre-email behaviour — OTP codes are shown on screen (devCode) and receipt
 * creation simply skips the email step. Removing the env vars rolls the
 * whole feature back with no code changes.
 */
import { env } from './env';
import type { Transaction } from '../../src/types';

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_TIMEOUT_MS = 10_000;
const APPS_SCRIPT_TIMEOUT_MS = 15_000;

export type EmailFailureReason = 'NOT_CONFIGURED' | 'AUTH' | 'QUOTA' | 'NETWORK' | 'UNKNOWN';

export type EmailProviderName = 'apps_script' | 'brevo';

/**
 * NOTE on the discriminant: this repo's tsconfig does NOT enable strict/
 * strictNullChecks, and TypeScript cannot narrow boolean-literal discriminated
 * unions in that mode. String-literal discriminants DO narrow, so the result
 * uses status 'ok' | 'error' instead of a boolean — do not "simplify" this
 * back to a boolean flag.
 *
 * `provider` names the transport that produced the result; `fallbackUsed`
 * (ok results only) is true when the primary provider failed and the standby
 * delivered the email.
 */
export type EmailSendResult =
  | { status: 'ok'; messageId: string; provider?: EmailProviderName; fallbackUsed?: boolean }
  | { status: 'error'; reason: EmailFailureReason; detail: string; provider?: EmailProviderName };

/** True only when Brevo is wired up (BREVO_API_KEY present in the environment). */
export const isBrevoEnabled = (): boolean => Boolean(env.BREVO_API_KEY);

/** True only when the Apps Script Gmail relay is wired up (/exec URL set). */
export const isAppsScriptConfigured = (): boolean => Boolean(env.APPS_SCRIPT_EMAIL_URL);

/** True when at least one email transport is configured. */
export const isEmailEnabled = (): boolean =>
  isAppsScriptConfigured() || isBrevoEnabled();

/**
 * Decides which transport sends and which stands by.
 * Explicit EMAIL_PROVIDER wins when that provider is configured; otherwise
 * auto-detect (apps_script first, then brevo — the Gmail relay is the owner's
 * chosen primary). Returns null when no transport is configured.
 */
export const chooseEmailRoute = (): {
  primary: EmailProviderName;
  fallback: EmailProviderName | null;
} | null => {
  const explicit = env.EMAIL_PROVIDER;
  const appsScript = isAppsScriptConfigured();
  const brevo = isBrevoEnabled();

  let primary: EmailProviderName | null = null;
  if (explicit === 'apps_script' && appsScript) primary = 'apps_script';
  else if (explicit === 'brevo' && brevo) primary = 'brevo';
  else if (appsScript) primary = 'apps_script';
  else if (brevo) primary = 'brevo';
  if (!primary) return null;

  const other: EmailProviderName = primary === 'apps_script' ? 'brevo' : 'apps_script';
  const otherConfigured = other === 'apps_script' ? appsScript : brevo;
  const fallback = env.EMAIL_FALLBACK_ENABLED && otherConfigured ? other : null;
  return { primary, fallback };
};

/** Cheap presence indicator for /api/health — never calls either API. */
export const emailStatus = (): string => {
  const route = chooseEmailRoute();
  if (!route) return 'not_configured';
  return route.fallback
    ? `${route.primary} (fallback: ${route.fallback})`
    : route.primary;
};

/** Kept for continuity with the Brevo-only era (health checks + rollback). */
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

/*
 * Brand system (matches the club crest: navy ring, gold stars, white field)
 * and the app's primary blue used for the PAID pill — see the owner's receipt
 * design inspo (white card + PAID badge + cream amount block).
 */
const NAVY = '#1e2a5e';
const NAVY_DEEP = '#15204a';
const BLUE = '#2563eb';
const GOLD = '#f0b429';
const CREAM = '#faf7ee';
const INK = '#1f2937';
const PAGE_BG = '#eef1f6';
const FOOT_BG = '#f5f7fa';
const LINE = '#edf0f5';
// Transparent club crest hosted on the app itself (public/logo-email.png).
// Remote <img> works in Gmail/Apple Mail; alt text shows if a client blocks it.
const CREST_URL = `${env.PUBLIC_SITE_URL}/logo-email.png`;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-05" + "14:32" -> "5 Dec 2026, 14:32" (falls back to the raw string). */
const prettyDate = (date: unknown, time?: unknown): string => {
  const raw = String(date || '').trim();
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  const cleanTime = String(time || '').trim();
  if (!match) return [raw, cleanTime].filter(Boolean).join(' ');
  const year = match[1];
  const month = MONTHS_SHORT[Number(match[2]) - 1] || match[2];
  const day = Number(match[3]);
  return `${day} ${month} ${year}${cleanTime ? `, ${cleanTime}` : ''}`;
};

const FONT = 'font-family:Arial,Helvetica,sans-serif;';

/** Card header: crest + club name/tagline left, status pill right (PAID / VERIFICATION...). */
const crestHeader = (pillText: string, pillBg: string): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td valign="middle">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td valign="middle" style="padding-right:12px;"><img src="${CREST_URL}" width="44" height="44" alt="SC Basimbuzi crest" style="display:block; width:44px; height:44px; border-radius:50%;" /></td>
        <td valign="middle">
          <div style="font-size:16px; font-weight:bold; letter-spacing:1px; color:${NAVY_DEEP};">SC BASIMBUZI</div>
          <div style="font-size:9px; font-weight:bold; letter-spacing:1.8px; color:#8892a6; margin-top:3px;">OFFICIAL RECEIPTS &amp; FINANCE SYSTEM</div>
        </td>
      </tr></table>
    </td>
    <td valign="top" align="right">
      <span style="display:inline-block; background:${pillBg}; color:#ffffff; font-size:11px; font-weight:bold; letter-spacing:1.2px; padding:7px 14px; border-radius:999px;">${esc(pillText)}</span>
    </td>
  </tr></table>`;

/**
 * White-card shell: gold ribbon on top, header, body, and a footer band with
 * the crest's three gold stars. 560px, table-based — safe across email clients.
 */
const emailShell = (headerHtml: string, bodyHtml: string): string => `
<!DOCTYPE html>
<html>
  <body style="margin:0; padding:0; background-color:${PAGE_BG};">
    <center>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${PAGE_BG};">
      <tr><td align="center" style="padding:28px 10px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px; max-width:100%; background:#ffffff; border:1px solid #e3e7ef; border-radius:14px; overflow:hidden;">
          <tr><td height="4" style="height:4px; line-height:4px; font-size:0; background-color:${GOLD};">&nbsp;</td></tr>
          <tr><td style="padding:20px 26px 18px;">${headerHtml}</td></tr>
          <tr><td>${bodyHtml}</td></tr>
          <tr><td style="background-color:${FOOT_BG}; padding:14px 26px 16px; text-align:center;">
            <div style="font-size:10px; letter-spacing:6px; color:${GOLD}; margin-bottom:6px;">★ ★ ★</div>
            <div style="font-size:10.5px; color:#8a93a6; line-height:1.65; ${FONT}">
              This is an automated message from the SC Basimbuzi receipt system
              (${env.PUBLIC_SITE_URL.replace(/^https?:\/\//, '')}). If you were not expecting it, please ignore it
              and contact the club. Replies reach the club at sc.basimbuzi1925@gmail.com.
            </div>
          </td></tr>
        </table>
      </td></tr>
    </table>
    </center>
  </body>
</html>`.trim();

/** Cream amount panel (the ticket-stub nod): label, big amount, purpose, receipt chip. */
const amountBlock = (opts: { label: string; amount: string; purpose: string; chip: string }): string => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="background-color:${CREAM}; padding:18px 26px 20px;">
      <div style="font-size:10px; font-weight:bold; letter-spacing:1.6px; color:#98a0b3;">${esc(opts.label)}</div>
      <div style="font-size:30px; font-weight:bold; color:${NAVY_DEEP}; margin-top:6px; letter-spacing:0.3px;">${esc(opts.amount)}</div>
      <div style="font-size:13px; color:${INK}; margin-top:5px;">${esc(opts.purpose)}</div>
      <div style="margin-top:12px;">
        <span style="display:inline-block; background:#ffffff; border:1px solid #d9deea; border-radius:999px; padding:5px 13px; font-size:11.5px; font-weight:bold; letter-spacing:0.8px; color:${NAVY};">${esc(opts.chip)}</span>
      </div>
    </td>
  </tr></table>`;

/** One label/value detail row; `last` row drops the separator line. Values are pre-escaped. */
const detailRow = (label: string, value: string, last: boolean): string => `
      <tr>
        <td style="padding:11px 0; font-size:11.5px; letter-spacing:0.4px; color:#98a0b3; width:42%; border-bottom:${last ? '0' : `1px solid ${LINE}`}; ${FONT}">${esc(label)}</td>
        <td align="right" valign="top" style="padding:11px 0; font-size:13px; font-weight:bold; color:${INK}; border-bottom:${last ? '0' : `1px solid ${LINE}`}; ${FONT}">${value}</td>
      </tr>`;

/** Shared options shape for both transports (`tags` is Brevo-only metadata). */
export type SendEmailOptions = {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  tags?: string[];
};

/**
 * The one dispatcher every template uses: send via the primary provider,
 * and — unless EMAIL_FALLBACK=false — automatically retry via the other
 * configured provider when the primary fails. The returned result names the
 * provider that actually handled the message.
 */
export const sendViaAnyProvider = async (opts: SendEmailOptions): Promise<EmailSendResult> => {
  const route = chooseEmailRoute();
  if (!route) {
    return {
      status: 'error',
      reason: 'NOT_CONFIGURED',
      detail: 'No email provider is configured (APPS_SCRIPT_EMAIL_URL / BREVO_API_KEY both missing)'
    };
  }

  const primary = await (route.primary === 'apps_script'
    ? sendViaAppsScript(opts)
    : sendBrevoEmail(opts));
  if (primary.status === 'ok') {
    return { ...primary, provider: route.primary };
  }

  if (!route.fallback) {
    return { ...primary, provider: route.primary };
  }
  const standby = await (route.fallback === 'apps_script'
    ? sendViaAppsScript(opts)
    : sendBrevoEmail(opts));
  if (standby.status === 'ok') {
    return { ...standby, provider: route.fallback, fallbackUsed: true };
  }
  // Both failed — report the PRIMARY failure as the canonical error.
  return { ...primary, provider: route.primary };
};

/**
 * Apps Script Gmail relay transport. Posts the message to the club's own
 * /exec web app, which sends it with MailApp from the club's real Gmail
 * address. Maps every failure onto the shared failure reasons.
 */
const sendViaAppsScript = async (opts: SendEmailOptions): Promise<EmailSendResult> => {
  const url = env.APPS_SCRIPT_EMAIL_URL;
  if (!url) {
    return { status: 'error', reason: 'NOT_CONFIGURED', detail: 'APPS_SCRIPT_EMAIL_URL is not set' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APPS_SCRIPT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: env.APPS_SCRIPT_EMAIL_SECRET,
        to: opts.to,
        toName: opts.toName || '',
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        fromName: env.APPS_SCRIPT_SENDER_NAME
      }),
      signal: controller.signal
    });

    const raw = (await res.text().catch(() => '')).slice(0, 500);
    if (!res.ok) {
      return {
        status: 'error',
        reason: 'UNKNOWN',
        detail: `Gmail relay responded HTTP ${res.status} ${raw}`.trim()
      };
    }

    let data: { ok?: boolean; error?: string; messageId?: string } | null = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    if (!data) {
      return {
        status: 'error',
        reason: 'UNKNOWN',
        detail: `Gmail relay returned a non-JSON response — check that the deployment access is "Anyone" (${raw.slice(0, 160) || 'empty response'})`
      };
    }
    if (data.ok !== true) {
      const msg = String(data.error || 'the relay rejected the request');
      if (/unauthorized|secret/i.test(msg)) {
        return {
          status: 'error',
          reason: 'AUTH',
          detail: `Gmail relay rejected the shared secret — APPS_SCRIPT_EMAIL_SECRET must match the script's SHARED_SECRET (${msg})`
        };
      }
      if (/quota|too many|limit/i.test(msg)) {
        return { status: 'error', reason: 'QUOTA', detail: msg };
      }
      return { status: 'error', reason: 'UNKNOWN', detail: msg };
    }
    return { status: 'ok', messageId: String(data.messageId || '') };
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return {
      status: 'error',
      reason: 'NETWORK',
      detail: aborted
        ? `the Gmail relay did not respond within ${APPS_SCRIPT_TIMEOUT_MS / 1000}s (Apps Script cold starts can be slow — try again)`
        : err instanceof Error
          ? err.message
          : String(err)
    };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Brevo transport. Maps Brevo/API/network outcomes onto the failure reasons
 * the handlers translate into the UI's existing email_status values.
 */
export const sendBrevoEmail = async (opts: SendEmailOptions): Promise<EmailSendResult> => {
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
  const timer = setTimeout(() => controller.abort(), BREVO_TIMEOUT_MS);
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
        ? `Brevo API did not respond within ${BREVO_TIMEOUT_MS / 1000}s`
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
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:24px 26px 26px;">
      <div style="font-size:18px; font-weight:bold; color:${NAVY_DEEP};">${heading}</div>
      <p style="font-size:13px; color:${INK}; line-height:1.7; margin:10px 0 18px;">
        Use the 6-digit code below to sign in. It expires in 10 minutes and can be used once.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td align="center" style="background-color:${CREAM}; border:1px dashed ${GOLD}; border-radius:12px; padding:20px 0 22px;">
          <span style="font-size:32px; font-weight:bold; letter-spacing:8px; color:${NAVY_DEEP};">${esc(code)}</span>
        </td>
      </tr></table>
      <p style="font-size:11.5px; color:#8a93a6; line-height:1.6; margin:16px 0 0;">
        Never share this code. The club will never call or message you asking for it.
      </p>
    </td>
  </tr></table>`;
  return sendViaAnyProvider({
    to: email,
    subject: `Your SC Basimbuzi sign-in code: ${code}`,
    html: emailShell(crestHeader('VERIFICATION', NAVY), bodyHtml),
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

/**
 * Staff invite / password-reset: the recipient chooses their OWN password on
 * the public /set-password page. The link is single-use and expires after
 * INVITE_TTL_HOURS; the club never sees the password the staff member picks.
 */
export const sendStaffInviteEmail = async (
  to: string,
  opts: { name: string; roleLabel: string; link: string; hours: number; reset: boolean }
): Promise<EmailSendResult> => {
  const heading = opts.reset
    ? 'Set your new SC Basimbuzi password'
    : 'You have been added to the SC Basimbuzi system';
  const intro = opts.reset
    ? 'A new password link was requested for your staff account. Tap the button below and choose your own new password — the club does not see it.'
    : `You have been added to the club system as ${opts.roleLabel}. Create your own password with the button below — the person who added you never sees it.`;
  const bodyHtml = `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:24px 26px 26px;">
      <div style="font-size:18px; font-weight:bold; color:${NAVY_DEEP};">${esc(heading)}</div>
      <p style="font-size:13px; color:${INK}; line-height:1.7; margin:10px 0 18px;">${esc(intro)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td align="center">
          <a href="${esc(opts.link)}" style="display:inline-block; background-color:${BLUE}; color:#ffffff; font-size:14px; font-weight:bold; letter-spacing:0.6px; padding:13px 30px; border-radius:10px; text-decoration:none;">Set my password</a>
        </td>
      </tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr>
        <td align="center" style="background-color:${CREAM}; border:1px dashed ${GOLD}; border-radius:12px; padding:12px 10px;">
          <div style="font-size:10px; font-weight:bold; letter-spacing:1.4px; color:#98a0b3; margin-bottom:5px;">IF THE BUTTON DOES NOT WORK, COPY THIS LINK</div>
          <div style="font-size:11.5px; color:${NAVY_DEEP}; word-break:break-all;">${esc(opts.link)}</div>
        </td>
      </tr></table>
      <p style="font-size:11.5px; color:#8a93a6; line-height:1.6; margin:16px 0 0;">
        This link works once and expires in ${esc(String(opts.hours))} hours. If it expires, ask the club
        to send a fresh one. If you were not expecting this email, you can safely ignore it.
      </p>
    </td>
  </tr></table>`;
  return sendViaAnyProvider({
    to,
    toName: opts.name,
    subject: opts.reset
      ? 'Set your SC Basimbuzi password'
      : 'Welcome to SC Basimbuzi — set your password',
    html: emailShell(crestHeader(opts.reset ? 'PASSWORD LINK' : 'WELCOME', NAVY), bodyHtml),
    text: [
      `SC Basimbuzi — ${opts.reset ? 'password reset link' : 'staff invitation'}`,
      '',
      intro,
      '',
      `Open this link to set your password (single use, expires in ${opts.hours} hours):`,
      opts.link,
      '',
      'If you were not expecting this email, ignore it and contact the club.'
    ].join('\n'),
    tags: ['staff_invite']
  });
};

/** Formatted copy of a receipt (inflow) or expense voucher (outflow). */
export const sendReceiptEmail = async (tx: Transaction): Promise<EmailSendResult> => {
  const isOutflow = String(tx.type || 'INFLOW').toUpperCase() === 'OUTFLOW';
  const title = isOutflow ? `Voucher ${tx.receiptNumber}` : `Receipt ${tx.receiptNumber}`;
  const purpose = tx.paymentPurpose || tx.category || '—';
  const rows: Array<[string, string]> = [
    [isOutflow ? 'Paid to' : 'Received from', esc(tx.payerName)],
    ['Date', esc(prettyDate(tx.date, tx.time))],
    ['Payment method', esc(tx.paymentMethod || '—')]
  ];
  if (tx.paymentReference) rows.push(['Reference', esc(tx.paymentReference)]);
  if (isOutflow && tx.approvedBy) rows.push(['Approved by', esc(tx.approvedBy)]);
  const statusRaw = String(tx.paymentStatus || '').trim();
  if (statusRaw) {
    rows.push(['Status', esc(statusRaw.charAt(0).toUpperCase() + statusRaw.slice(1).toLowerCase())]);
  }
  rows.push(['Issued by', esc(tx.generatedBy || 'SC Basimbuzi System')]);

  const note = isOutflow
    ? 'This is a record of an expense paid out by the club. It was saved in the club ledger at the moment of recording.'
    : 'This payment has been recorded in the club ledger. Keep this email as your proof of payment.';

  const bodyHtml = `
  ${amountBlock({
    label: isOutflow ? 'AMOUNT PAID OUT' : 'AMOUNT PAID',
    amount: formatUgx(tx.amount),
    purpose,
    chip: `${isOutflow ? 'VOUCHER' : 'RECEIPT'} ${tx.receiptNumber}`
  })}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:6px 26px 2px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
        .map(([label, value], i) => detailRow(label, value, i === rows.length - 1))
        .join('')}
      </table>
    </td>
  </tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:14px 26px 22px;">
      <div style="font-size:12px; color:#6b7280; line-height:1.7;">${esc(note)}</div>
    </td>
  </tr></table>`;

  return sendViaAnyProvider({
    to: tx.email,
    toName: tx.payerName,
    subject: isOutflow
      ? `SC Basimbuzi expense voucher ${tx.receiptNumber} — ${formatUgx(tx.amount)}`
      : `SC Basimbuzi receipt ${tx.receiptNumber} — ${formatUgx(tx.amount)}`,
    html: emailShell(crestHeader(isOutflow ? 'PAID OUT' : 'PAID', BLUE), bodyHtml),
    text: [
      title,
      `Purpose: ${purpose}`,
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

// ---------------------------------------------------------------------------
// Merch order lifecycle emails (Phase D) — same crest shell as receipts.
// ---------------------------------------------------------------------------

export type MerchEmailKind =
  | 'placed'
  | 'proof_received'
  | 'approved'
  | 'rejected'
  | 'ready'
  | 'delivered';

export interface MerchEmailOrder {
  id: string;
  memberName: string;
  itemName: string;
  size: string;
  shirtName?: string;
  shirtNumber?: number;
  priceUgx: number;
  location?: string;
  paymentReference?: string;
  rejectionReason?: string;
  deliveryNote?: string;
  receiptNumber?: string;
}

/** Club contact address shown when a buyer needs the club's help (no public tracking page exists). */
const merchContactLine = (): string =>
  `Keep this email — it confirms your order. If you ever need help with it, just reply to this email or contact the club and quote your order number.`;

const merchPrintLine = (order: MerchEmailOrder): string => {
  const print = [String(order.shirtName || '').trim(), Number(order.shirtNumber) > 0 ? String(order.shirtNumber) : '']
    .filter(Boolean)
    .join(' ');
  return print ? `— print: ${print}` : '';
};

const MERCH_KIND_META: Record<MerchEmailKind, { pill: string; pillBg: string; heading: string; note: string }> = {
  placed: {
    pill: 'ORDER PLACED',
    pillBg: NAVY,
    heading: 'Your merch order was received',
    note: 'Pay the amount shown to the club account, then upload your payment confirmation screenshot in the merch page or the member portal. The treasurer verifies every payment before your kit is prepared.'
  },
  proof_received: {
    pill: 'UNDER REVIEW',
    pillBg: NAVY,
    heading: 'Payment proof received',
    note: 'Your payment confirmation screenshot was received and is now waiting for the treasurer to verify it. You will get an email once it is approved.'
  },
  approved: {
    pill: 'PAYMENT VERIFIED',
    pillBg: BLUE,
    heading: 'Payment verified — your kit is being prepared',
    note: 'The treasurer verified your payment and your official receipt is attached in the following email. Procurement & Logistics will prepare your kit and notify you when it is ready.'
  },
  rejected: {
    pill: 'PROOF REJECTED',
    pillBg: '#b91c1c',
    heading: 'Payment proof could not be verified',
    note: 'The treasurer could not verify the screenshot you uploaded. Please re-upload a clear screenshot (or PDF) of your payment confirmation in the member portal.'
  },
  ready: {
    pill: 'READY',
    pillBg: '#7c3aed',
    heading: 'Your kit is ready',
    note: 'Your order is packed and ready. Pick it up / receive it at the location you provided, or contact the club to arrange handover.'
  },
  delivered: {
    pill: 'DELIVERED',
    pillBg: '#15803d',
    heading: 'Order delivered — thank you',
    note: 'This order is complete. Thank you for supporting SC Basimbuzi in official colours.'
  }
};

export const sendMerchMemberEmail = async (
  to: string,
  kind: MerchEmailKind,
  order: MerchEmailOrder
): Promise<EmailSendResult> => {
  const meta = MERCH_KIND_META[kind];
  const purposeLine = `${order.itemName}${order.size ? ` (${order.size})` : ''} ${merchPrintLine(order)}`.trim();
  const rows: Array<[string, string]> = [
    ['Order', esc(order.id)],
    ['Member', esc(order.memberName)],
    ['Deliver to', esc(order.location || '—')]
  ];
  if (order.paymentReference) rows.push(['Payment reference', esc(order.paymentReference)]);
  if (order.receiptNumber) rows.push(['Receipt issued', esc(order.receiptNumber)]);
  if (kind === 'rejected' && order.rejectionReason) {
    rows.push(['Reason', esc(order.rejectionReason)]);
  }
  if (kind === 'delivered' && order.deliveryNote) {
    rows.push(['Delivery note', esc(order.deliveryNote)]);
  }

  // placed/rejected both leave the buyer owing an action (pay + upload proof /
  // re-upload) — remind them how to get their proof to the club.
  const noteText = ['placed', 'rejected'].includes(kind)
    ? `${meta.note} ${merchContactLine()}`
    : meta.note;

  const bodyHtml = `
  ${amountBlock({
    label: 'ORDER TOTAL',
    amount: formatUgx(order.priceUgx),
    purpose: purposeLine,
    chip: `ORDER ${order.id}`
  })}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:6px 26px 2px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
        .map(([label, value], i) => detailRow(label, value, i === rows.length - 1))
        .join('')}
      </table>
    </td>
  </tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:14px 26px 22px;">
      <div style="font-size:12px; color:#6b7280; line-height:1.7;">${esc(noteText)}</div>
    </td>
  </tr></table>`;

  return sendViaAnyProvider({
    to,
    toName: order.memberName,
    subject: `SC Basimbuzi order ${order.id} — ${meta.heading}`,
    html: emailShell(crestHeader(meta.pill, meta.pillBg), bodyHtml),
    text: [
      `SC Basimbuzi — ${meta.heading}`,
      `Order: ${order.id}`,
      `Item: ${purposeLine}`,
      `Total: ${formatUgx(order.priceUgx)}`,
      `Deliver to: ${order.location || '—'}`,
      order.rejectionReason ? `Reason: ${order.rejectionReason}` : '',
      '',
      noteText
    ]
      .filter(Boolean)
      .join('\n'),
    tags: [`merch_${kind}`]
  });
};

/** Builds the branded staff alert body (shared by the notify loop). */
export const buildMerchStaffAlert = (
  intro: string,
  order: MerchEmailOrder
): { html: string; text: string } => {
  const purposeLine = `${order.itemName}${order.size ? ` (${order.size})` : ''} ${merchPrintLine(order)}`.trim();
  const rows: Array<[string, string]> = [
    ['Order', esc(order.id)],
    ['Member', esc(order.memberName)],
    ['Item', esc(purposeLine)],
    ['Amount', esc(formatUgx(order.priceUgx))],
    ['Deliver to', esc(order.location || '—')]
  ];
  if (order.paymentReference) rows.push(['Payment reference', esc(order.paymentReference)]);

  const html = `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:22px 26px 4px;">
      <div style="font-size:16px; font-weight:bold; color:${NAVY_DEEP};">${esc(intro)}</div>
      <p style="font-size:12.5px; color:${INK}; line-height:1.7; margin:8px 0 0;">
        Open the SC Basimbuzi admin portal, Merchandise tab, to action this order.
      </p>
    </td>
  </tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${FONT}"><tr>
    <td style="padding:6px 26px 22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
        .map(([label, value], i) => detailRow(label, value, i === rows.length - 1))
        .join('')}
      </table>
    </td>
  </tr></table>`;

  return {
    html: emailShell(crestHeader('MERCH DESK', NAVY), html),
    text: [`SC Basimbuzi — ${intro}`, ...rows.map(([l, v]) => `${l}: ${v.replace(/<[^>]+>/g, '')}`)].join('\n')
  };
};

/** One staff-facing alert (single recipient convenience wrapper). */
export const sendMerchStaffAlert = async (
  to: string,
  toName: string,
  subject: string,
  intro: string,
  order: MerchEmailOrder
): Promise<EmailSendResult> => {
  const body = buildMerchStaffAlert(intro, order);
  return sendViaAnyProvider({
    to,
    toName,
    subject,
    html: body.html,
    text: body.text,
    tags: ['merch_staff_alert']
  });
};
