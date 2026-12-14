/**
 * Pure helpers for the staff invite / self-set-password flow — NO database or
 * network I/O here so every function is unit-testable (see
 * tests/critical-logic.test.ts, "staff invite" block).
 *
 * Flow: an OWNER/admin creates or picks a staff account and sends a password
 * link. The link carries a random one-time token; the backend stores only the
 * SHA-256 hash of the token, so a database leak never leaks usable links.
 * The staff member opens /set-password, chooses their own password (min 8
 * chars, letter + number) and the club owner never sees it.
 */
import crypto from 'crypto';
import { env } from './env';

/** How long signup/password links stay valid (resend is one click). */
export const SIGNUP_TTL_HOURS = 24;
export const INVITE_TTL_HOURS = SIGNUP_TTL_HOURS;

export const MIN_INVITE_PASSWORD_LENGTH = 8;
export const MAX_INVITE_PASSWORD_LENGTH = 100;

/** Cryptographically strong, URL-safe one-time token (256 bits). */
export const generateInviteToken = (): string =>
  crypto.randomBytes(32).toString('base64url');

/** Only the hash is stored — the raw token lives exclusively in the email/link. */
export const hashInviteToken = (token: string): string =>
  crypto.createHash('sha256').update(String(token || '')).digest('hex');

/** Expiry timestamp (ISO) for a fresh invite. */
export const inviteExpiryIso = (fromIso?: string): string => {
  const baseMs = fromIso ? new Date(fromIso).getTime() : Date.now();
  const safeBase = Number.isNaN(baseMs) ? Date.now() : baseMs;
  return new Date(safeBase + INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();
};

/** A link is usable only while unused and unexpired. */
export const isInviteUsable = (
  row: { used_at?: string | null; expires_at?: string | null } | null | undefined,
  nowIso: string = new Date().toISOString()
): boolean => {
  if (!row) return false;
  if (row.used_at) return false;
  const expMs = new Date(String(row.expires_at || '')).getTime();
  const nowMs = new Date(nowIso).getTime();
  if (Number.isNaN(expMs) || Number.isNaN(nowMs)) return false;
  return expMs > nowMs;
};

/**
 * Password rules for SELF-SET staff passwords. Stricter than the owner's
 * legacy "quick password" path (which allowed 4 chars) because nobody but the
 * staff member will ever know this password — it must survive on its own.
 */
export const validateInvitePassword = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const value = String(raw ?? '');
  if (value.length < MIN_INVITE_PASSWORD_LENGTH) {
    return {
      status: 'error',
      error: `Choose a password with at least ${MIN_INVITE_PASSWORD_LENGTH} characters.`
    };
  }
  if (value.length > MAX_INVITE_PASSWORD_LENGTH) {
    return {
      status: 'error',
      error: `Passwords are limited to ${MAX_INVITE_PASSWORD_LENGTH} characters.`
    };
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return { status: 'error', error: 'Use at least one letter and one number in your password.' };
  }
  return { status: 'ok', value };
};

/** Hides most of an email address for display on the public page. */
export const maskEmail = (email: string): string => {
  const value = String(email || '').trim().toLowerCase();
  const at = value.indexOf('@');
  if (at <= 0) return value;
  const local = value.slice(0, at);
  const domain = value.slice(at);
  const head = local.slice(0, Math.min(2, local.length));
  const stars = '*'.repeat(Math.max(1, Math.min(6, local.length - head.length)));
  return `${head}${stars}${domain}`;
};

/** Public site base — mirrors the constant used by the email templates. */
export const PUBLIC_SITE_BASE = env.PUBLIC_SITE_URL;

/** The exact link that goes into the email (and the admin's copyable fallback). */
export const inviteLinkUrl = (token: string): string =>
  `${PUBLIC_SITE_BASE}/set-password?token=${encodeURIComponent(token)}`;

/** Friendly role names for the invite email / UI. */
export const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Administrator',
  ISSUER: 'Receipt Issuer',
  MEDIA: 'Media Officer',
  TREASURER: 'Treasurer',
  PROCUREMENT: 'Procurement & Logistics',
  SECRETARY: 'General Secretary',
  PRESIDENT: 'President',
  VICE_PRESIDENT: 'Vice President',
  SPORTS_DIRECTOR: 'Sports Director'
};

export const roleLabel = (role: string): string =>
  ROLE_LABELS[String(role || '').trim().toUpperCase()] || String(role || 'Staff');
