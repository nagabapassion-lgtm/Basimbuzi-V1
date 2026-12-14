/**
 * Pure merch order logic — no DB access here (hermetic, unit-testable).
 * Handlers in handlers/merch.ts use these validators/transitions so the
 * lifecycle rules exist in exactly one place.
 *
 * NOTE on discriminants: this repo's tsconfig has no strictNullChecks, and
 * boolean flags do NOT narrow unions in that mode — so every validator uses
 * the string discriminant status 'ok' | 'error' (same pattern as email.ts).
 */
import type {
  MerchOrderStatus,
  MerchAnalyticsInputRow,
  MerchSpendInputRow,
  MerchAnalytics
} from '../../src/types';

export const MERCH_ORDER_STATUSES: MerchOrderStatus[] = [
  'PLACED',
  'PAYMENT_SUBMITTED',
  'PAYMENT_APPROVED',
  'READY',
  'DELIVERED',
  'REJECTED',
  'CANCELLED'
];

/** Expense category locked onto supplier payments issued from the Merchandise tab. */
export const MERCH_EXPENSE_CATEGORY = 'Merchandise Production';

/** Ledger category stamped on auto-issued inflow receipts for merch sales. */
export const MERCH_RECEIPT_CATEGORY = 'Merchandise';

/** Terminal statuses (no further transitions allowed). */
export const TERMINAL_STATUSES: MerchOrderStatus[] = ['DELIVERED', 'CANCELLED'];

const ALLOWED_TRANSITIONS: Record<MerchOrderStatus, MerchOrderStatus[]> = {
  PLACED: ['PAYMENT_SUBMITTED', 'CANCELLED'],
  PAYMENT_SUBMITTED: ['PAYMENT_APPROVED', 'REJECTED', 'CANCELLED'],
  REJECTED: ['PAYMENT_SUBMITTED', 'CANCELLED'],
  PAYMENT_APPROVED: ['READY', 'CANCELLED'],
  READY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: []
};

export const canTransition = (from: string, to: string): boolean => {
  const allowed = ALLOWED_TRANSITIONS[from as MerchOrderStatus];
  return Array.isArray(allowed) && allowed.includes(to as MerchOrderStatus);
};

export type MerchAction = 'approve' | 'reject' | 'ready' | 'deliver' | 'proof_upload' | 'cancel';

const ACTION_TARGET: Record<MerchAction, MerchOrderStatus> = {
  approve: 'PAYMENT_APPROVED',
  reject: 'REJECTED',
  ready: 'READY',
  deliver: 'DELIVERED',
  proof_upload: 'PAYMENT_SUBMITTED',
  cancel: 'CANCELLED'
};

export const targetStatusForAction = (action: string): MerchOrderStatus | null =>
  (ACTION_TARGET as Record<string, MerchOrderStatus | undefined>)[String(action)] || null;

/** Which statuses a member may cancel from (self-service). */
export const memberCanCancelFrom: MerchOrderStatus[] = ['PLACED', 'PAYMENT_SUBMITTED', 'REJECTED'];

/** Shirt printing name: 1-20 visible chars, letters/spaces/dots/apostrophes/hyphens. */
export const validateShirtName = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return { status: 'ok', value: '' };
  if (value.length < 2 || value.length > 20) {
    return { status: 'error', error: 'Shirt name must be 2-20 characters.' };
  }
  if (!/^[A-Za-z .'`-]+$/.test(value)) {
    return { status: 'error', error: 'Shirt name may only contain letters, spaces, dots, apostrophes and hyphens.' };
  }
  return { status: 'ok', value };
};

/** Shirt printing number: empty = none, else an integer 15-99. */
export const validateShirtNumber = (
  raw: unknown
): { status: 'ok'; value: number } | { status: 'error'; error: string } => {
  const text = String(raw ?? '').trim();
  if (!text) return { status: 'ok', value: 0 };
  if (!/^\d{1,2}$/.test(text) || Number(text) < 15 || Number(text) > 99) {
    return { status: 'error', error: 'Shirt number must be a whole number between 15 and 99.' };
  }
  return { status: 'ok', value: Number(text) };
};

export const validateLocation = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 160);
  if (value.length < 3) {
    return { status: 'error', error: 'Enter your delivery location (area / campus / town).' };
  }
  return { status: 'ok', value };
};

export interface ProofParseResult {
  status: 'ok' | 'error';
  error?: string;
  mime?: string;
  ext?: string;
  buffer?: Buffer;
}

const PROOF_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

/**
 * Validates a data-URL payment screenshot (image or PDF). The 4 MB cap keeps
 * the request under Vercel's serverless body limit.
 */
export const parseProofDataUrl = (raw: unknown, maxBytes = 4 * 1024 * 1024): ProofParseResult => {
  const dataUrl = String(raw ?? '').trim();
  if (!dataUrl) return { status: 'error', error: 'Payment screenshot is required.' };
  const match = dataUrl.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return { status: 'error', error: 'Upload a valid JPG, PNG, WEBP or PDF payment proof.' };
  }
  const mime = match[1].toLowerCase();
  const ext = PROOF_MIMES[mime];
  if (!ext) {
    return { status: 'error', error: 'Payment proof must be a JPG, PNG, WEBP image or a PDF.' };
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) return { status: 'error', error: 'The uploaded file appears to be empty.' };
  if (buffer.length > maxBytes) {
    return { status: 'error', error: 'Payment proof must be smaller than 4 MB. Compress or screenshot the confirmation again.' };
  }
  return { status: 'ok', mime, ext, buffer };
};

export const STATUS_LABELS: Record<MerchOrderStatus, string> = {
  PLACED: 'Order placed',
  PAYMENT_SUBMITTED: 'Payment proof submitted',
  PAYMENT_APPROVED: 'Payment verified',
  READY: 'Ready for pickup / delivery',
  DELIVERED: 'Delivered',
  REJECTED: 'Payment proof rejected',
  CANCELLED: 'Cancelled'
};

/** Statuses whose price counts as money received by the club. */
const REVENUE_STATUSES: MerchOrderStatus[] = ['PAYMENT_APPROVED', 'READY', 'DELIVERED'];

export const computeMerchAnalytics = (
  orders: MerchAnalyticsInputRow[],
  spendRows: MerchSpendInputRow[],
  month?: string
): MerchAnalytics => {
  const inMonth = (dateStr: string): boolean =>
    !month || String(dateStr || '').slice(0, 7) === month;

  const statusCounts = MERCH_ORDER_STATUSES.reduce(
    (acc, s) => ({ ...acc, [s]: 0 }),
    {} as Record<MerchOrderStatus, number>
  );
  const unitsByItem = new Map<string, { itemName: string; size: string; units: number; amountUgx: number }>();
  const members = new Set<string>();
  let revenueUgx = 0;
  let revenueOrders = 0;

  for (const order of orders) {
    if (!inMonth(String(order.created_at || ''))) continue;
    const status = String(order.status || 'PLACED') as MerchOrderStatus;
    if (statusCounts[status] === undefined) continue;
    statusCounts[status] += 1;
    if (order.member_id) members.add(String(order.member_id));

    const amount = Math.max(0, Number(order.price_ugx) || 0);
    if (REVENUE_STATUSES.includes(status)) {
      revenueUgx += amount;
      revenueOrders += 1;
    }
    const key = `${order.item_name}|${order.size}`;
    if (status !== 'CANCELLED') {
      const bucket = unitsByItem.get(key) || { itemName: String(order.item_name || ''), size: String(order.size || ''), units: 0, amountUgx: 0 };
      bucket.units += 1;
      bucket.amountUgx += amount;
      unitsByItem.set(key, bucket);
    }
  }

  let supplierSpendUgx = 0;
  let supplierPayments = 0;
  for (const row of spendRows) {
    if (!inMonth(String(row.date || ''))) continue;
    const amount = Math.max(0, Number(row.amount) || 0);
    supplierSpendUgx += amount;
    supplierPayments += 1;
  }

  const totalOrders = MERCH_ORDER_STATUSES.reduce((sum, s) => sum + statusCounts[s], 0);

  return {
    totalOrders,
    distinctMembers: members.size,
    statusCounts,
    revenueUgx,
    revenueOrders,
    supplierSpendUgx,
    supplierPayments,
    marginUgx: revenueUgx - supplierSpendUgx,
    unitsByItem: Array.from(unitsByItem.values()).sort((a, b) => b.units - a.units)
  };
};

// ---------------------------------------------------------------------------
// Guest (non-member) ordering — shared pure helpers
// ---------------------------------------------------------------------------

/** member_id marker stored on orders placed without a member account. */
export const GUEST_MEMBER_ID = 'GUEST';

/** Guest display name: 2-60 visible characters. */
export const validateGuestName = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > 60) {
    return { status: 'error', error: 'Enter your full name (2-60 characters).' };
  }
  if (!/^[A-Za-z .'`-]+$/.test(value)) {
    return { status: 'error', error: 'Name may only contain letters, spaces, dots, apostrophes and hyphens.' };
  }
  return { status: 'ok', value };
};

const isPlausibleGuestEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120;

/** Guest email — required so the order confirmation + track link can be delivered. */
export const validateGuestEmail = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) {
    return { status: 'error', error: 'Enter your email address — the order confirmation and every status update are emailed there.' };
  }
  if (!isPlausibleGuestEmail(value)) {
    return { status: 'error', error: 'Enter a valid email address (e.g. you@example.com).' };
  }
  return { status: 'ok', value };
};

/**
 * Normalizes a phone for comparison: strips everything but digits, drops a
 * leading 0 and re-prefixes 256 (Uganda) so 0771234567, 256771234567 and
 * +256 77 123 4567 all compare equal. Returns the bare digits.
 */
export const normalizePhoneDigits = (raw: unknown): string => {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^0+/, '');
  if (stripped.length >= 9 && digits.startsWith('0')) return `256${stripped}`;
  return stripped || digits;
};

/** Guest phone — required so the club can reach the buyer about delivery. */
export const validateGuestPhone = (
  raw: unknown
): { status: 'ok'; value: string } | { status: 'error'; error: string } => {
  const digits = normalizePhoneDigits(raw);
  if (!digits) {
    return { status: 'error', error: 'Enter your phone number (e.g. 0771 234 567) — delivery is arranged on it.' };
  }
  if (digits.length < 9 || digits.length > 13) {
    return { status: 'error', error: 'Enter a valid phone number (9-13 digits).' };
  }
  return { status: 'ok', value: String(raw ?? '').trim() };
};

export interface OrderContactRow {
  member_email?: string;
  member_phone?: string;
}

/** Guest spam guard: how many open orders one email/phone may hold at once. */
export const GUEST_MAX_OPEN_ORDERS_PER_CONTACT = 5;

/** Friendly sentence fragment for emails, e.g. "Full Kit (L) — print: BRIAN 7". */
export const describeOrderItem = (order: {
  item_name?: string;
  size?: string;
  shirt_name?: string;
  shirt_number?: number;
}): string => {
  const parts: string[] = [String(order.item_name || 'Merch item')];
  if (order.size) parts.push(`(${order.size})`);
  const print = [String(order.shirt_name || '').trim(), Number(order.shirt_number) > 0 ? String(order.shirt_number) : '']
    .filter(Boolean)
    .join(' ');
  if (print) parts.push(`— print: ${print}`);
  return parts.join(' ');
};
