/**
 * Tests for email provider route selection (lib/backend/email.ts).
 *
 * Hermetic: no HTTP call is ever made — chooseEmailRoute() / emailStatus()
 * only read environment variables, and env.ts getters read process.env live,
 * so this file mutates process.env directly and restores it after each test.
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEmailRoute, emailStatus, isEmailEnabled } from '../lib/backend/email';

const ENV_KEYS = [
  'EMAIL_PROVIDER',
  'APPS_SCRIPT_EMAIL_URL',
  'APPS_SCRIPT_EMAIL_SECRET',
  'BREVO_API_KEY',
  'EMAIL_FALLBACK'
] as const;

/** Runs fn with a clean, controlled email environment (restores it after). */
const withEnv = (vars: Record<string, string | undefined>, fn: () => void): void => {
  const saved: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
};

const RELAY_URL = 'https://script.google.com/macros/s/AKfycbTEST/exec';

test('no provider configured -> null route, email disabled, health says not_configured', () => {
  withEnv({}, () => {
    assert.equal(chooseEmailRoute(), null);
    assert.equal(isEmailEnabled(), false);
    assert.equal(emailStatus(), 'not_configured');
  });
});

test('brevo only -> brevo primary, no fallback (pre-relay behaviour preserved)', () => {
  withEnv({ BREVO_API_KEY: 'xkeysib-test' }, () => {
    assert.deepEqual(chooseEmailRoute(), { primary: 'brevo', fallback: null });
    assert.equal(isEmailEnabled(), true);
    assert.equal(emailStatus(), 'brevo');
  });
});

test('relay only -> apps_script primary, no fallback', () => {
  withEnv({ APPS_SCRIPT_EMAIL_URL: RELAY_URL }, () => {
    assert.deepEqual(chooseEmailRoute(), { primary: 'apps_script', fallback: null });
    assert.equal(emailStatus(), 'apps_script');
  });
});

test('both configured -> apps_script primary with brevo fallback (owner default)', () => {
  withEnv({ APPS_SCRIPT_EMAIL_URL: RELAY_URL, BREVO_API_KEY: 'xkeysib-test' }, () => {
    assert.deepEqual(chooseEmailRoute(), { primary: 'apps_script', fallback: 'brevo' });
    assert.equal(emailStatus(), 'apps_script (fallback: brevo)');
  });
});

test('explicit EMAIL_PROVIDER=brevo flips the primary (the >100 emails/day switch)', () => {
  withEnv(
    { APPS_SCRIPT_EMAIL_URL: RELAY_URL, BREVO_API_KEY: 'xkeysib-test', EMAIL_PROVIDER: 'brevo' },
    () => {
      assert.deepEqual(chooseEmailRoute(), { primary: 'brevo', fallback: 'apps_script' });
    }
  );
});

test('explicit provider that is not configured falls back to auto-detect', () => {
  withEnv({ BREVO_API_KEY: 'xkeysib-test', EMAIL_PROVIDER: 'apps_script' }, () => {
    assert.deepEqual(chooseEmailRoute(), { primary: 'brevo', fallback: null });
  });
});

test('EMAIL_FALLBACK=false disables failover between providers', () => {
  withEnv(
    { APPS_SCRIPT_EMAIL_URL: RELAY_URL, BREVO_API_KEY: 'xkeysib-test', EMAIL_FALLBACK: 'false' },
    () => {
      assert.deepEqual(chooseEmailRoute(), { primary: 'apps_script', fallback: null });
      assert.equal(emailStatus(), 'apps_script');
    }
  );
});
