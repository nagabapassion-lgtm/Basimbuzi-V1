import type { ActiveTab } from './types';

/**
 * Sidebar-tab ⇄ URL-hash map for the admin portal (#/assistant, #/broadcast…).
 *
 * The 2026-12-19 lesson: `broadcast` and `assistant` were missing from this
 * map, so the FIRST tap on those sidebar tabs bounced straight back to the
 * dashboard (setActiveTab wrote the hash, the hashchange handler read it back,
 * did not recognize it and reset the tab). Second tap worked only because the
 * hash was already written and no hashchange fired again.
 *
 * RULE: every value of the ActiveTab union MUST have at least one key here —
 * scripts/test-club-assistant.ts enforces it.
 */
export const TAB_HASH_MAP: Record<string, ActiveTab> = {
  dashboard: 'dashboard',
  home: 'dashboard',
  generate: 'generate',
  receipt: 'generate',
  'issue-receipt': 'generate',
  transactions: 'transactions',
  ledger: 'transactions',
  members: 'members',
  directory: 'members',
  search: 'search',
  reports: 'reports',
  analytics: 'reports',
  website: 'website',
  news: 'website',
  cms: 'website',
  merch: 'merch',
  merchandise: 'merch',
  orders: 'merch',
  documents: 'documents',
  docs: 'documents',
  squad: 'squad',
  players: 'squad',
  exec: 'exec',
  summary: 'exec',
  users: 'users',
  administrators: 'users',
  sync: 'sync',
  settings: 'settings',
  audit: 'audit',
  logs: 'audit',
  broadcast: 'broadcast',
  broadcasts: 'broadcast',
  messages: 'broadcast',
  assistant: 'assistant',
  ai: 'assistant'
};

/** Read the active tab from the current URL hash (defaults to dashboard). */
export const getTabFromHash = (): ActiveTab => {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return TAB_HASH_MAP[raw] || 'dashboard';
};
