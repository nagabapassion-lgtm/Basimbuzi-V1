import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  decodeMemberSessionExpiry,
  readMemberSession,
  writeMemberSession
} from '../src/utils/memberSession';

const makeToken = (exp: number): string =>
  `header.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.signature`;

describe('Member session persistence', () => {
  test('reads a valid unexpired session and rejects an expired one', () => {
    const storage = new Map<string, string>();
    const session = {
      token: makeToken(2000),
      member: { email: 'member@example.com', name: 'Member' }
    };
    const storageLike = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    };

    writeMemberSession(storageLike, session, 'test-session');
    assert.deepStrictEqual(readMemberSession(storageLike, 'test-session', 1000), session);

    assert.strictEqual(readMemberSession(storageLike, 'test-session', 2000), null);
    assert.strictEqual(storage.has('test-session'), false);
  });

  test('decodes a base64url JWT expiry', () => {
    assert.strictEqual(decodeMemberSessionExpiry(makeToken(123456)), 123456);
    assert.strictEqual(decodeMemberSessionExpiry('invalid'), 0);
  });
});
