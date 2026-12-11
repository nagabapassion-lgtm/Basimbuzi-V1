export interface MemberSessionLike {
  token: string;
  member: {
    email: string;
    name: string;
  };
}

interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const MEMBER_SESSION_STORAGE_KEY = 'scb_member_session_v1';

export const decodeMemberSessionExpiry = (token: string): number => {
  try {
    const payload = String(token || '').split('.')[1];
    if (!payload) return 0;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = JSON.parse(globalThis.atob(padded));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) ? exp : 0;
  } catch {
    return 0;
  }
};

export const readMemberSession = (
  storage: SessionStorageLike,
  key: string = MEMBER_SESSION_STORAGE_KEY,
  now: number = Date.now()
): MemberSessionLike | null => {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const session = JSON.parse(raw) as MemberSessionLike;
    const token = String(session?.token || '').trim();
    const email = String(session?.member?.email || '').trim();
    const name = String(session?.member?.name || '').trim();
    if (!token || !email || !name || decodeMemberSessionExpiry(token) <= now) {
      storage.removeItem(key);
      return null;
    }
    return { token, member: { email, name } };
  } catch {
    try {
      storage.removeItem(key);
    } catch {}
    return null;
  }
};

export const writeMemberSession = (
  storage: SessionStorageLike,
  session: MemberSessionLike,
  key: string = MEMBER_SESSION_STORAGE_KEY
): void => {
  try {
    storage.setItem(key, JSON.stringify(session));
  } catch {}
};

export const clearMemberSession = (
  storage: SessionStorageLike,
  key: string = MEMBER_SESSION_STORAGE_KEY
): void => {
  try {
    storage.removeItem(key);
  } catch {}
};
