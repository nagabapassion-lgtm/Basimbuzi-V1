// Sync honesty: the dashboard must never present saved offline data as if it
// were a fresh central-database sync. Regression tests for the incident where
// a phone kept displaying a deleted receipt (UGX 11,000) for days because
// /api/bootstrap failures silently fell back to the localStorage ledger.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  stampLiveSync,
  readLastSyncAt,
  clearSyncStamp,
  describeSyncAge
} from '../src/utils/syncStatus';

const makeStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
    map
  };
};

describe('Sync freshness stamp', () => {
  test('stamps, reads and clears the last full-sync time', () => {
    const storage = makeStorage();
    assert.strictEqual(readLastSyncAt(storage), null);

    stampLiveSync(storage, 1_700_000_000_000);
    assert.strictEqual(readLastSyncAt(storage), 1_700_000_000_000);

    clearSyncStamp(storage);
    assert.strictEqual(readLastSyncAt(storage), null);
  });

  test('survives storage failures and junk values', () => {
    const throwing = {
      getItem: () => { throw new Error('storage denied'); },
      setItem: () => { throw new Error('storage denied'); },
      removeItem: () => { throw new Error('storage denied'); }
    };
    // Must not throw.
    stampLiveSync(throwing, 123);
    assert.strictEqual(readLastSyncAt(throwing), null);

    const junk = makeStorage();
    junk.setItem('sc_basimbuzi_last_sync_v2', 'not-a-number');
    assert.strictEqual(readLastSyncAt(junk), null);
  });

  test('describes sync age in human terms', () => {
    const now = Date.now();
    assert.strictEqual(describeSyncAge(now - 30_000, now), 'just now');
    assert.strictEqual(describeSyncAge(now - 5 * 60_000, now), '5 min ago');
    assert.strictEqual(describeSyncAge(now - 3 * 3_600_000, now), '3 hr ago');
    assert.strictEqual(describeSyncAge(now - 2 * 86_400_000, now), '2 days ago');
    assert.strictEqual(describeSyncAge(null, now), 'an unknown time ago');
  });
});

describe('getInitialData reports live vs cached honestly', () => {
  const BOOTSTRAP_TXS = [
    { receiptNumber: 'SB-2026-00001', type: 'INFLOW', amount: 11000, date: '2026-12-01', paymentStatus: 'COMPLETED' },
    { receiptNumber: 'SB-2026-00002', type: 'INFLOW', amount: 5000, date: '2026-12-02', paymentStatus: 'COMPLETED' }
  ];

  const installBrowserGlobals = () => {
    const storage = makeStorage();
    (globalThis as any).localStorage = {
      getItem: storage.getItem,
      setItem: storage.setItem,
      removeItem: storage.removeItem
    };
    return storage;
  };

  const loadApiClient = async () => {
    // api.ts creates its singleton at import time, so globals must exist first.
    const mod = await import('../src/services/api');
    return (mod as any).api;
  };

  test('a failed /api/bootstrap returns source "cached" with the saved-sync time', async () => {
    const storage = installBrowserGlobals();
    stampLiveSync(storage, 1_700_000_000_000);
    storage.setItem('sc_basimbuzi_txs_v2', JSON.stringify([
      { receiptNumber: 'SB-2026-00001', type: 'INFLOW', amount: 11000, date: '2026-12-01', paymentStatus: 'COMPLETED' }
    ]));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('network unreachable');
    }) as typeof fetch;

    try {
      const api = await loadApiClient();
      const result = await api.getInitialData('owner@example.com', 0);
      assert.strictEqual(result.source, 'cached');
      assert.strictEqual(result.lastSyncAt, 1_700_000_000_000);
      assert.strictEqual(result.transactions.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('a successful /api/bootstrap returns source "live" and stamps the sync', async () => {
    const storage = installBrowserGlobals();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/api/bootstrap')) {
        return new Response(JSON.stringify({
          success: true,
          data: {
            settings: { organizationName: 'SC Basimbuzi' },
            transactions: BOOTSTRAP_TXS,
            users: [],
            auditLogs: []
          }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/settings')) {
        return new Response(JSON.stringify({ success: true, data: {} }), {
          status: 200, headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ success: false }), {
        status: 404, headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    try {
      const api = await loadApiClient();
      const result = await api.getInitialData('owner@example.com', 0);
      assert.strictEqual(result.source, 'live');
      assert.strictEqual(result.lastSyncAt, null);
      assert.strictEqual(result.transactions.length, 2);
      assert.ok(readLastSyncAt(storage) !== null, 'live sync must stamp freshness');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
