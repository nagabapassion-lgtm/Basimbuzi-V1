// Sync freshness tracking.
//
// WHY THIS EXISTS: the dashboard can silently fall back to the localStorage
// ledger cache whenever /api/bootstrap fails (offline, expired session, cut
// mobile transfer). When that happens the app used to keep displaying totals
// as if they were current — one device showed a deleted receipt for days.
// Every time the app replaces its local ledger with a FULL central sync it
// stamps the time; when it serves cached data it reports how old that data
// is so the UI can say so honestly.

const SYNC_TS_KEY = 'sc_basimbuzi_last_sync_v2';

export type SyncSource = 'live' | 'cached';

export interface SyncMeta {
  source: SyncSource;
  /** Timestamp (ms) of the last FULL central sync, or null when unknown. */
  lastSyncAt: number | null;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** Records that the local ledger was just replaced by a full central sync. */
export function stampLiveSync(storage: StorageLike, ts: number = Date.now()): void {
  try {
    storage.setItem(SYNC_TS_KEY, String(ts));
  } catch {
    // Storage unavailable (private mode etc.) — freshness just stays unknown.
  }
}

/** Returns when the local ledger was last fully synced, or null. */
export function readLastSyncAt(storage: StorageLike): number | null {
  try {
    const raw = storage.getItem(SYNC_TS_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  } catch {
    return null;
  }
}

/** Removes the stamp (e.g. when the local ledger is cleared). */
export function clearSyncStamp(storage: StorageLike): void {
  try {
    storage.removeItem(SYNC_TS_KEY);
  } catch {
    // Ignore.
  }
}

/** Human-readable age for banners, e.g. "3 days ago". */
export function describeSyncAge(ts: number | null, now: number = Date.now()): string {
  if (!ts || ts > now) return 'an unknown time ago';
  const seconds = Math.floor((now - ts) / 1000);
  if (seconds < 90) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 90) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 36) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? '' : 's'} ago`;
}
