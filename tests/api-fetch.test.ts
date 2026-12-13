import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  safeFetchJson,
  setAuthTokenForRequests
} from '../src/utils/apiFetch';

describe('API auth token handling', () => {
  test('uses an in-memory bearer token when localStorage is unavailable', async () => {
    const originalFetch = globalThis.fetch;
    let authorization = '';

    setAuthTokenForRequests('fresh-incognito-token');
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      authorization = (init?.headers as Record<string, string>)?.Authorization || '';
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    try {
      const result = await safeFetchJson<{ success: boolean }>('/api/bootstrap');
      assert.strictEqual(result?.success, true);
      assert.strictEqual(authorization, 'Bearer fresh-incognito-token');
    } finally {
      setAuthTokenForRequests('');
      globalThis.fetch = originalFetch;
    }
  });
});
