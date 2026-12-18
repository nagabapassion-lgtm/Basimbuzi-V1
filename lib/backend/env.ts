/**
 * Server-side environment access for the Supabase-backed backend.
 * These variables MUST never reach the browser bundle.
 */
import { config as loadDotenv } from 'dotenv';

// Safe to call in every runtime (Vercel functions, AI Studio container, local dev).
// Missing .env files are fine — Vercel injects env vars via the platform.
loadDotenv({ quiet: true });

const clean = (value: string | undefined): string => String(value || '').trim();

export const env = {
  get SUPABASE_URL(): string {
    return clean(process.env.SUPABASE_URL);
  },
  get SUPABASE_SERVICE_ROLE_KEY(): string {
    return clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  },
  get SESSION_SECRET(): string {
    return clean(process.env.SESSION_SECRET);
  },
  get PUBLIC_SITE_URL(): string {
    return (clean(process.env.PUBLIC_SITE_URL) || 'https://www.scbasimbuzi.site').replace(/\/+$/, '');
  },
  // --- Brevo transactional email (feature-flagged by presence of the key) ---
  // All three live ONLY in Vercel environment variables (Production), never
  // in the repo. When BREVO_API_KEY is absent the app falls back to the
  // pre-Brevo behaviour (OTP codes shown on screen; no receipt emails).
  get BREVO_API_KEY(): string {
    return clean(process.env.BREVO_API_KEY);
  },
  get BREVO_SENDER_EMAIL(): string {
    return clean(process.env.BREVO_SENDER_EMAIL) || 'sc.basimbuzi1925@gmail.com';
  },
  get BREVO_SENDER_NAME(): string {
    return clean(process.env.BREVO_SENDER_NAME) || 'SC Basimbuzi';
  },

  // --- Club Assistant (read-only AI; feature-flagged by presence of the key) ---
  // The owner creates a free Gemini API key in Google AI Studio
  // (aistudio.google.com) and stores it in Vercel as GEMINI_API_KEY (enable it
  // for BOTH Production and Preview). When absent, the Club Assistant tab
  // answers with a polite "not configured yet" message and NOTHING else in
  // the app changes. GEMINI_MODEL is an OPTIONAL override — when unset, the
  // assistant asks Google which models the key can actually use and picks the
  // best available flash model itself (lesson of 2026-12-18: gemini-2.5-flash
  // was retired by Google and new API keys got HTTP 404, so a hardcoded
  // default silently breaks whenever Google renames or retires a model).
  get GEMINI_API_KEY(): string {
    return clean(process.env.GEMINI_API_KEY);
  },
  get GEMINI_MODEL(): string {
    return clean(process.env.GEMINI_MODEL);
  },

  // --- Email provider selection ---
  // PRIMARY = the Apps Script Gmail relay (emails leave the club's real Gmail
  // account, e.g. sc.basimbuzi1925@gmail.com — no third-party From rewriting).
  // STANDBY = Brevo (kept configured; auto-used on failure or when switched).
  // EMAIL_PROVIDER: 'apps_script' | 'brevo'. When unset the route is
  // auto-detected: apps_script first (if configured), then brevo. See
  // EMAIL-RELAY-GUIDE.md for the one-time setup.
  get EMAIL_PROVIDER(): string {
    return clean(process.env.EMAIL_PROVIDER).toLowerCase();
  },
  // Apps Script Gmail relay — configured = the /exec deployment URL is set.
  get APPS_SCRIPT_EMAIL_URL(): string {
    return clean(process.env.APPS_SCRIPT_EMAIL_URL);
  },
  // Shared secret between Vercel and the relay script (rejects strangers).
  get APPS_SCRIPT_EMAIL_SECRET(): string {
    return clean(process.env.APPS_SCRIPT_EMAIL_SECRET);
  },
  // Display name on emails sent through the relay.
  get APPS_SCRIPT_SENDER_NAME(): string {
    return clean(process.env.APPS_SCRIPT_SENDER_NAME) || 'SC Basimbuzi';
  },
  // When the primary provider fails, automatically try the other configured
  // provider (default: on). Set EMAIL_FALLBACK=false to disable.
  get EMAIL_FALLBACK_ENABLED(): boolean {
    const raw = clean(process.env.EMAIL_FALLBACK).toLowerCase();
    return raw !== 'false' && raw !== '0' && raw !== 'off';
  }
};

export const isBackendConfigured = (): boolean =>
  Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
