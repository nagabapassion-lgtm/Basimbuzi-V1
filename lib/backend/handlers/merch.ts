/**
 * Merch order lifecycle handlers (Phase D).
 *
 * Member side (member bearer, /api/me/merch-orders...):
 *   POST create order (+optional payment proof), GET my orders,
 *   POST :id/proof (upload/replace), POST :id/cancel (self-service).
 *
 * Staff side (/api/admin/merch/...):
 *   list/detail/analytics (treasurer + procurement + owner/admin),
 *   approve/reject (canApproveMerchPayments — auto-issues the SB receipt),
 *   ready/deliver + supplier payments (canFulfilMerch),
 *   cancel (owner/admin/treasurer), proof signed URL (approvers only).
 *
 * Every transition writes merch_events + audit_log; status emails ride the
 * dual-provider email system and NEVER block or invalidate the order.
 */
import crypto from 'crypto';
import { getDb } from '../db';
import { requireStaff } from '../auth';
import {
  describeEmailFailure,
  isEmailEnabled,
  sendMerchMemberEmail,
  buildMerchStaffAlert,
  sendReceiptEmail,
  type MerchEmailOrder
} from '../email';
import { notifyStaffRoles } from '../notify';
import { uploadPrivateFile, getPrivateFileUrl, BUCKET_PROOFS } from '../storage';
import {
  canTransition,
  computeMerchAnalytics,
  describeOrderItem,
  GUEST_MAX_OPEN_ORDERS_PER_CONTACT,
  GUEST_MEMBER_ID,
  memberCanCancelFrom,
  normalizePhoneDigits,
  parseProofDataUrl,
  targetStatusForAction,
  validateGuestEmail,
  validateGuestName,
  validateGuestPhone,
  validateLocation,
  validateShirtName,
  validateShirtNumber,
  MERCH_EXPENSE_CATEGORY,
  MERCH_RECEIPT_CATEGORY
} from '../merch-logic';
import {
  getSettings,
  isPlaceholderMemberEmail,
  logAudit,
  memberRowToMember,
  nextReceiptNumber,
  nowDateStr,
  nowTimeStr
} from '../store';
import { mapTxRow } from '../map';
import { fail, ok, errorResult, getParam } from '../types';
import type { HandlerCtx, HandlerResult, StaffUser } from '../types';
import type { MerchOrder, MerchOrderStatus } from '../../../src/types';

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

const verifyMember = async (
  ctx: HandlerCtx
): Promise<{ email: string; memberId: string } | null> => {
  const auth = String(ctx.headers.authorization || ctx.headers.Authorization || '').trim();
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const { verifyToken } = await import('../auth');
  const payload = verifyToken(auth.slice(7).trim());
  if (!payload || payload.kind !== 'member') return null;
  return {
    email: String(payload.sub || '').trim().toLowerCase(),
    memberId: String(payload.memberId || '')
  };
};

const loadMemberForSession = async (email: string, memberId: string) => {
  const { data, error } = await getDb()
    .from('members')
    .select('*')
    .limit(20000);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const byEmail = rows.find(
    (m: any) => String(m.email || '').trim().toLowerCase() === email
  );
  const row =
    (memberId ? rows.find((m: any) => String(m.id) === memberId) : undefined) || byEmail;
  return row ? memberRowToMember(row) : null;
};

const mapOrderRow = (row: any): MerchOrder => ({
  id: String(row.id || ''),
  memberId: String(row.member_id || ''),
  memberName: String(row.member_name || ''),
  memberEmail: String(row.member_email || ''),
  memberPhone: String(row.member_phone || ''),
  itemId: String(row.item_id || ''),
  itemName: String(row.item_name || ''),
  size: String(row.size || ''),
  shirtName: String(row.shirt_name || ''),
  shirtNumber: Number(row.shirt_number) || 0,
  priceUgx: Math.max(0, Number(row.price_ugx) || 0),
  status: String(row.status || 'PLACED') as MerchOrderStatus,
  paymentReference: String(row.payment_reference || ''),
  location: String(row.location || ''),
  notes: String(row.notes || ''),
  hasProof: Boolean(row.proof_path),
  proofUploadedAt: row.proof_uploaded_at ? String(row.proof_uploaded_at) : undefined,
  rejectionReason: row.rejection_reason ? String(row.rejection_reason) : undefined,
  approvedBy: row.approved_by ? String(row.approved_by) : undefined,
  approvedAt: row.approved_at ? String(row.approved_at) : undefined,
  readyBy: row.ready_by ? String(row.ready_by) : undefined,
  readyAt: row.ready_at ? String(row.ready_at) : undefined,
  deliveredBy: row.delivered_by ? String(row.delivered_by) : undefined,
  deliveredAt: row.delivered_at ? String(row.delivered_at) : undefined,
  deliveryNote: row.delivery_note ? String(row.delivery_note) : undefined,
  cancelledBy: row.cancelled_by ? String(row.cancelled_by) : undefined,
  cancelReason: row.cancel_reason ? String(row.cancel_reason) : undefined,
  receiptNumber: row.receipt_number ? String(row.receipt_number) : undefined,
  createdAt: String(row.created_at || ''),
  updatedAt: String(row.updated_at || '')
});

const loadOrderRow = async (orderId: string) => {
  const { data, error } = await getDb()
    .from('merch_orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
};

const recordEvent = async (
  orderId: string,
  actor: string,
  fromStatus: string,
  toStatus: string,
  note: string
): Promise<void> => {
  await getDb().from('merch_events').insert({
    order_id: orderId,
    actor_email: actor,
    from_status: fromStatus,
    to_status: toStatus,
    note: note || '',
    created_at: new Date().toISOString()
  });
};

const merchEmailPayload = (order: any): MerchEmailOrder => ({
  id: String(order.id),
  memberName: String(order.member_name || ''),
  itemName: String(order.item_name || ''),
  size: String(order.size || ''),
  shirtName: String(order.shirt_name || ''),
  shirtNumber: Number(order.shirt_number) || 0,
  priceUgx: Math.max(0, Number(order.price_ugx) || 0),
  location: String(order.location || ''),
  paymentReference: String(order.payment_reference || ''),
  rejectionReason: String(order.rejection_reason || ''),
  deliveryNote: String(order.delivery_note || ''),
  receiptNumber: String(order.receipt_number || '')
});

/** Fires the member status email + staff alerts; failures logged, never thrown. */
const sendStatusEmail = async (
  kind: 'placed' | 'proof_received' | 'approved' | 'rejected' | 'ready' | 'delivered',
  order: any,
  alertRoles?: string[],
  alertIntro?: string
): Promise<void> => {
  try {
    if (!isEmailEnabled()) return;
    const payload = merchEmailPayload(order);
    const email = String(order.member_email || '').trim().toLowerCase();
    if (email) {
      const sent = await sendMerchMemberEmail(email, kind, payload);
      if (sent.status === 'error') {
        await logAudit({
          user: 'Merch System',
          userEmail: email,
          action: 'EMAIL_FAILED',
          receiptNumber: order.id,
          description: `Merch ${kind} email for ${order.id} failed: ${describeEmailFailure(sent.reason)} (${sent.detail}).`
        });
      }
    }
    if (alertRoles && alertRoles.length > 0) {
      const alert = buildMerchStaffAlert(
        alertIntro || 'Merch order status update',
        payload
      );
      // The buyer's inbox already receives the member email for this event —
      // skip it in the staff alert so nobody gets the same order twice.
      const notify = await notifyStaffRoles(
        alertRoles,
        `SC Basimbuzi order ${order.id} — ${describeOrderItem(payload)}`,
        alert.html,
        alert.text,
        email ? [email] : []
      );
      if (notify.failed > 0) {
        await logAudit({
          user: 'Merch System',
          userEmail: '',
          action: 'EMAIL_FAILED',
          receiptNumber: order.id,
          description: `Merch staff alert for ${order.id}: ${notify.failed}/${notify.recipients} failed. ${notify.errors.slice(0, 2).join('; ')}`
        });
      }
    }
  } catch (err) {
    console.error('sendStatusEmail failed:', err instanceof Error ? err.message : err);
  }
};

/** Loads a CMS merch item for ordering; shared by member + guest create. */
const loadOrderableItem = async (
  itemId: string,
  size: string
): Promise<{ status: 'ok'; item: any; priceUgx: number } | { status: 'error'; error: string; code: number }> => {
  if (!itemId) return { status: 'error', error: 'Select an item to order.', code: 400 };
  if (!size) return { status: 'error', error: 'Select a size.', code: 400 };
  const { data: siteRow } = await getDb().from('site_content').select('content').eq('id', 1).maybeSingle();
  const site = siteRow?.content && typeof siteRow.content === 'object' ? siteRow.content : {};
  const items: any[] = Array.isArray(site.merch) ? site.merch : [];
  const item = items.find((m: any) => String(m?.id || '') === itemId);
  if (!item) return { status: 'error', error: 'That item is no longer available.', code: 400 };
  if (item.inStock === false) return { status: 'error', error: 'That item is currently out of stock.', code: 400 };
  const sizes: string[] = Array.isArray(item.sizes) && item.sizes.length > 0 ? item.sizes : ['S', 'M', 'L', 'XL'];
  if (!sizes.includes(size)) return { status: 'error', error: 'Select a valid size for this item.', code: 400 };
  const priceUgx = Math.max(0, Number(item.priceUgx) || 0);
  if (priceUgx <= 0) return { status: 'error', error: 'This item has no price configured yet. Please contact the club.', code: 400 };
  return { status: 'ok', item, priceUgx };
};

const canSeeMerch = (user: StaffUser): boolean =>
  user.role === 'OWNER' ||
  user.role === 'ADMIN' ||
  user.role === 'TREASURER' ||
  user.role === 'PROCUREMENT' ||
  user.permissions.canApproveMerchPayments === true ||
  user.permissions.canFulfilMerch === true;

const canApprove = (user: StaffUser): boolean =>
  user.role === 'OWNER' ||
  user.role === 'ADMIN' ||
  user.role === 'TREASURER' ||
  user.permissions.canApproveMerchPayments === true;

const canFulfil = (user: StaffUser): boolean =>
  user.role === 'OWNER' ||
  user.role === 'ADMIN' ||
  user.permissions.canFulfilMerch === true;

const canCancelStaff = (user: StaffUser): boolean =>
  user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'TREASURER';

// ---------------------------------------------------------------------------
// MEMBER ENDPOINTS
// ---------------------------------------------------------------------------

// POST /api/me/merch-orders {itemId, size, shirtName, shirtNumber, location, notes, paymentReference, proofDataUrl}
export const meCreateOrder = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const member = await verifyMember(ctx);
    if (!member) {
      return fail(401, { success: false, error: 'Please sign in as a member to order merch.' });
    }
    const record = await loadMemberForSession(member.email, member.memberId);
    if (!record) {
      return fail(403, { success: false, error: 'No member record matches your session. Contact the club secretariat.' });
    }

    const body = ctx.body || {};
    const itemId = String(body.itemId || '').trim();
    const size = String(body.size || '').trim().slice(0, 12);
    if (!itemId) return fail(400, { success: false, error: 'Select an item to order.' });
    if (!size) return fail(400, { success: false, error: 'Select a size.' });

    // Load the merch item from CMS and snapshot name + price.
    const { data: siteRow } = await getDb().from('site_content').select('content').eq('id', 1).maybeSingle();
    const site = siteRow?.content && typeof siteRow.content === 'object' ? siteRow.content : {};
    const items: any[] = Array.isArray(site.merch) ? site.merch : [];
    const item = items.find((m: any) => String(m?.id || '') === itemId);
    if (!item) return fail(400, { success: false, error: 'That item is no longer available.' });
    if (item.inStock === false) return fail(400, { success: false, error: 'That item is currently out of stock.' });
    const sizes: string[] = Array.isArray(item.sizes) && item.sizes.length > 0 ? item.sizes : ['S', 'M', 'L', 'XL'];
    if (!sizes.includes(size)) return fail(400, { success: false, error: 'Select a valid size for this item.' });
    const priceUgx = Math.max(0, Number(item.priceUgx) || 0);
    if (priceUgx <= 0) return fail(400, { success: false, error: 'This item has no price configured yet. Please contact the club.' });

    const shirtName = validateShirtName(body.shirtName);
    if (shirtName.status === 'error') return fail(400, { success: false, error: shirtName.error });
    const shirtNumber = validateShirtNumber(body.shirtNumber);
    if (shirtNumber.status === 'error') return fail(400, { success: false, error: shirtNumber.error });
    const location = validateLocation(body.location);
    if (location.status === 'error') return fail(400, { success: false, error: location.error });
    const notes = String(body.notes || '').trim().slice(0, 300);
    const paymentReference = String(body.paymentReference || '').trim().slice(0, 80);

    // Optional payment proof uploaded together with the order.
    const proof = body.proofDataUrl ? parseProofDataUrl(body.proofDataUrl) : { status: 'none' as const };
    if (proof.status === 'error') {
      return fail(400, { success: false, error: proof.error });
    }

    // Cap open orders per member (spam guard).
    const { count: openCount } = await getDb()
      .from('merch_orders')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', String(record.id))
      .in('status', ['PLACED', 'PAYMENT_SUBMITTED', 'PAYMENT_APPROVED', 'READY']);
    if ((openCount || 0) >= 10) {
      return fail(429, {
        success: false,
        error: 'You already have 10 open orders. Please wait for them to be delivered or contact the club.'
      });
    }

    const year = nowDateStr().slice(0, 4);
    const orderId = await nextReceiptNumber(`MER-${year}`);

    let proofPath = '';
    let proofAt: string | null = null;
    if (proof.status === 'ok') {
      // uploadPrivateFile re-validates the same data URL (size cap, MIME).
      const upload = await uploadPrivateFile(BUCKET_PROOFS, `orders/${orderId}`, body.proofDataUrl);
      if (!upload.ok) return fail(400, { success: false, error: upload.error });
      proofPath = upload.path!;
      proofAt = new Date().toISOString();
    }

    const nowIso = new Date().toISOString();
    const status: MerchOrderStatus = proofPath ? 'PAYMENT_SUBMITTED' : 'PLACED';
    const insertRow = {
      id: orderId,
      member_id: String(record.id),
      member_name: String(record.name || ''),
      member_email: String(record.email || member.email || '').trim().toLowerCase(),
      member_phone: String(record.phone || ''),
      item_id: itemId,
      item_name: String(item.name || 'Club item').slice(0, 100),
      size,
      shirt_name: shirtName.value,
      shirt_number: shirtNumber.value,
      price_ugx: priceUgx,
      status,
      payment_reference: paymentReference,
      location: location.value,
      notes,
      proof_path: proofPath,
      proof_uploaded_at: proofAt,
      created_at: nowIso,
      updated_at: nowIso
    };
    const { error: insErr } = await getDb().from('merch_orders').insert(insertRow);
    if (insErr) throw new Error(insErr.message);

    await recordEvent(orderId, `member:${member.email}`, '', status, proofPath ? 'Order placed with payment proof' : 'Order placed (proof pending)');
    await logAudit({
      user: String(record.name || member.email),
      userEmail: member.email,
      action: 'MERCH_ORDER_PLACED',
      receiptNumber: orderId,
      description: `Member ${record.name} placed merch order ${orderId}: ${describeOrderItem(insertRow)} — UGX ${priceUgx.toLocaleString()} (${status}).`
    });

    await sendStatusEmail('placed', insertRow, ['TREASURER', 'OWNER'], `New merch order placed${proofPath ? ' with payment proof' : ' — proof pending'}`);

    return ok({
      success: true,
      data: mapOrderRow(insertRow),
      message: proofPath
        ? `Order ${orderId} placed. Your payment proof will be verified by the treasurer.`
        : `Order ${orderId} placed. Upload your payment screenshot to move it forward.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/me/merch-orders
export const meListMyOrders = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const member = await verifyMember(ctx);
    if (!member) {
      return fail(401, { success: false, error: 'Please sign in as a member to view your orders.' });
    }
    const record = await loadMemberForSession(member.email, member.memberId);
    if (!record) {
      return ok({ success: true, data: { orders: [], events: {} } });
    }
    const { data, error } = await getDb()
      .from('merch_orders')
      .select('*')
      .eq('member_id', String(record.id))
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    const orders = (data || []).map(mapOrderRow);
    const orderIds = orders.map(o => o.id);
    const eventsByOrder: Record<string, any[]> = {};
    if (orderIds.length > 0) {
      const { data: events } = await getDb()
        .from('merch_events')
        .select('*')
        .in('order_id', orderIds)
        .order('created_at', { ascending: true });
      for (const ev of events || []) {
        const list = eventsByOrder[String(ev.order_id)] || [];
        list.push({
          id: String(ev.id),
          actor: String(ev.actor_email || ''),
          fromStatus: String(ev.from_status || ''),
          toStatus: String(ev.to_status || ''),
          note: String(ev.note || ''),
          createdAt: String(ev.created_at || '')
        });
        eventsByOrder[String(ev.order_id)] = list;
      }
    }
    return ok({ success: true, data: { orders, events: eventsByOrder } });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/me/merch-orders/:id/proof {proofDataUrl}
export const meUploadProof = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const member = await verifyMember(ctx);
    if (!member) {
      return fail(401, { success: false, error: 'Please sign in as a member to upload your payment proof.' });
    }
    const orderId = getParam(ctx, 'id').trim();
    const row = await loadOrderRow(orderId);
    if (!row) return fail(404, { success: false, error: 'Order not found.' });
    if (String(row.member_id) !== String(member.memberId || '') && String(row.member_email).toLowerCase() !== member.email) {
      return fail(403, { success: false, error: 'This order belongs to another member.' });
    }
    const target = targetStatusForAction('proof_upload');
    if (!canTransition(String(row.status), target!)) {
      return fail(400, {
        success: false,
        error: `This order is ${String(row.status)} — payment proof can no longer be uploaded. Contact the club if this is wrong.`
      });
    }

    const proof = parseProofDataUrl(ctx.body?.proofDataUrl);
    if (proof.status === 'error') return fail(400, { success: false, error: proof.error });
    const upload = await uploadPrivateFile(BUCKET_PROOFS, `orders/${orderId}`, ctx.body?.proofDataUrl);
    if (!upload.ok) return fail(400, { success: false, error: upload.error });

    const nowIso = new Date().toISOString();
    const { data: updated, error: updErr } = await getDb()
      .from('merch_orders')
      .update({
        status: 'PAYMENT_SUBMITTED',
        proof_path: upload.path,
        proof_uploaded_at: nowIso,
        rejection_reason: '',
        updated_at: nowIso
      })
      .eq('id', orderId)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);

    await recordEvent(orderId, `member:${member.email}`, String(row.status), 'PAYMENT_SUBMITTED', 'Payment proof uploaded');
    await logAudit({
      user: String(row.member_name || member.email),
      userEmail: member.email,
      action: 'MERCH_PROOF_UPLOADED',
      receiptNumber: orderId,
      description: `Payment proof uploaded for merch order ${orderId}.`
    });
    await sendStatusEmail('proof_received', updated, ['TREASURER', 'OWNER'], 'Payment proof uploaded — awaiting your verification');

    return ok({ success: true, data: mapOrderRow(updated), message: 'Payment proof uploaded. The treasurer will verify it shortly.' });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/me/merch-orders/:id/cancel
export const meCancelOrder = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const member = await verifyMember(ctx);
    if (!member) {
      return fail(401, { success: false, error: 'Please sign in as a member to cancel your order.' });
    }
    const orderId = getParam(ctx, 'id').trim();
    const row = await loadOrderRow(orderId);
    if (!row) return fail(404, { success: false, error: 'Order not found.' });
    if (String(row.member_id) !== String(member.memberId || '') && String(row.member_email).toLowerCase() !== member.email) {
      return fail(403, { success: false, error: 'This order belongs to another member.' });
    }
    if (!memberCanCancelFrom.includes(String(row.status) as MerchOrderStatus)) {
      return fail(400, {
        success: false,
        error: 'This order has already been approved. Ask the club treasurer or owner to cancel it.'
      });
    }
    const reason = String(ctx.body?.reason || '').trim().slice(0, 200) || 'Cancelled by member';
    const nowIso = new Date().toISOString();
    const { data: updated, error: updErr } = await getDb()
      .from('merch_orders')
      .update({
        status: 'CANCELLED',
        cancelled_by: `member:${member.email}`,
        cancel_reason: reason,
        updated_at: nowIso
      })
      .eq('id', orderId)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);

    await recordEvent(orderId, `member:${member.email}`, String(row.status), 'CANCELLED', reason);
    await logAudit({
      user: String(row.member_name || member.email),
      userEmail: member.email,
      action: 'MERCH_CANCELLED',
      receiptNumber: orderId,
      description: `Merch order ${orderId} cancelled by member.`
    });
    return ok({ success: true, data: mapOrderRow(updated), message: 'Order cancelled.' });
  } catch (err) {
    return errorResult(err);
  }
};

// ---------------------------------------------------------------------------
// GUEST (NON-MEMBER) ORDERING — public, no sign-in
//
// Anyone can order WITHOUT an account. The guest supplies name, email and
// phone; the MER-… reference is issued on screen and every later stage change
// (proof received, verified, ready, delivered, rejected) is EMAILED to the
// guest — there is deliberately NO public order search/tracking page (owner's
// privacy decision: a lookup keyed on reference + contact would let anyone
// fish for other people's orders). Guests are capped per contact to blunt
// spam. All transitions follow the exact same lifecycle, events, audits and
// emails as member orders.
// ---------------------------------------------------------------------------

const OPEN_ORDER_STATUSES = ['PLACED', 'PAYMENT_SUBMITTED', 'PAYMENT_APPROVED', 'READY'];

const countOpenGuestOrdersFor = async (email: string, phone: string): Promise<number> => {
  const emailNorm = String(email || '').trim().toLowerCase();
  const phoneDigits = normalizePhoneDigits(phone);
  const { data, error } = await getDb()
    .from('merch_orders')
    .select('member_email, member_phone')
    .eq('member_id', GUEST_MEMBER_ID)
    .in('status', OPEN_ORDER_STATUSES)
    .limit(500);
  if (error) throw new Error(error.message);
  let count = 0;
  for (const row of data || []) {
    if (emailNorm && String(row.member_email || '').trim().toLowerCase() === emailNorm) count += 1;
    else if (phoneDigits) {
      const rowDigits = normalizePhoneDigits(row.member_phone);
      if (rowDigits && rowDigits.slice(-9) === phoneDigits.slice(-9)) count += 1;
    }
  }
  return count;
};

// POST /api/public/merch-orders {itemId, size, shirtName, shirtNumber, location, notes,
//                                paymentReference, proofDataUrl, guestName, guestEmail, guestPhone, consent}
export const publicCreateGuestOrder = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const body = ctx.body || {};
    if (body.consent !== true && body.consent !== 'true' && body.consent !== 'on') {
      return fail(400, { success: false, error: 'Please agree to the Privacy Notice to place your order.' });
    }

    const name = validateGuestName(body.guestName);
    if (name.status === 'error') return fail(400, { success: false, error: name.error });
    const email = validateGuestEmail(body.guestEmail);
    if (email.status === 'error') return fail(400, { success: false, error: email.error });
    const phone = validateGuestPhone(body.guestPhone);
    if (phone.status === 'error') return fail(400, { success: false, error: phone.error });

    const itemId = String(body.itemId || '').trim();
    const size = String(body.size || '').trim().slice(0, 12);
    const loaded = await loadOrderableItem(itemId, size);
    if (loaded.status === 'error') return fail(loaded.code, { success: false, error: loaded.error });

    const shirtName = validateShirtName(body.shirtName);
    if (shirtName.status === 'error') return fail(400, { success: false, error: shirtName.error });
    const shirtNumber = validateShirtNumber(body.shirtNumber);
    if (shirtNumber.status === 'error') return fail(400, { success: false, error: shirtNumber.error });
    const location = validateLocation(body.location);
    if (location.status === 'error') return fail(400, { success: false, error: location.error });
    const notes = String(body.notes || '').trim().slice(0, 300);
    const paymentReference = String(body.paymentReference || '').trim().slice(0, 80);

    // Optional payment proof uploaded together with the order.
    const proof = body.proofDataUrl ? parseProofDataUrl(body.proofDataUrl) : { status: 'none' as const };
    if (proof.status === 'error') {
      return fail(400, { success: false, error: proof.error });
    }

    // Spam guard: cap open orders per email/phone contact.
    const openCount = await countOpenGuestOrdersFor(email.value, phone.value);
    if (openCount >= GUEST_MAX_OPEN_ORDERS_PER_CONTACT) {
      return fail(429, {
        success: false,
        error: `This email/phone already has ${GUEST_MAX_OPEN_ORDERS_PER_CONTACT} open orders. Please wait for them to be delivered or contact the club.`
      });
    }

    const year = nowDateStr().slice(0, 4);
    const orderId = await nextReceiptNumber(`MER-${year}`);

    let proofPath = '';
    let proofAt: string | null = null;
    if (proof.status === 'ok') {
      const upload = await uploadPrivateFile(BUCKET_PROOFS, `orders/${orderId}`, body.proofDataUrl);
      if (!upload.ok) return fail(400, { success: false, error: upload.error });
      proofPath = upload.path!;
      proofAt = new Date().toISOString();
    }

    const nowIso = new Date().toISOString();
    const status: MerchOrderStatus = proofPath ? 'PAYMENT_SUBMITTED' : 'PLACED';
    const insertRow = {
      id: orderId,
      member_id: GUEST_MEMBER_ID,
      member_name: name.value,
      member_email: email.value,
      member_phone: phone.value,
      item_id: itemId,
      item_name: String(loaded.item.name || 'Club item').slice(0, 100),
      size,
      shirt_name: shirtName.value,
      shirt_number: shirtNumber.value,
      price_ugx: loaded.priceUgx,
      status,
      payment_reference: paymentReference,
      location: location.value,
      notes,
      proof_path: proofPath,
      proof_uploaded_at: proofAt,
      created_at: nowIso,
      updated_at: nowIso
    };
    const { error: insErr } = await getDb().from('merch_orders').insert(insertRow);
    if (insErr) throw new Error(insErr.message);

    await recordEvent(orderId, `guest:${email.value}`, '', status, proofPath ? 'Guest order placed with payment proof' : 'Guest order placed (proof pending)');
    await logAudit({
      user: name.value,
      userEmail: email.value,
      action: 'MERCH_ORDER_PLACED',
      receiptNumber: orderId,
      description: `Guest ${name.value} (${phone.value}) placed merch order ${orderId}: ${describeOrderItem(insertRow)} — UGX ${loaded.priceUgx.toLocaleString()} (${status}).`
    });

    await sendStatusEmail('placed', insertRow, ['TREASURER', 'OWNER'], `New guest merch order placed${proofPath ? ' with payment proof' : ' — proof pending'}`);

    return ok({
      success: true,
      data: mapOrderRow(insertRow),
      message: proofPath
        ? `Order ${orderId} placed. Your payment proof will be verified by the treasurer.`
        : `Order ${orderId} placed. Pay to the club account, then send your payment screenshot or transaction ID to the club (reply to your confirmation email) so it can be attached to ${orderId}.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

// ---------------------------------------------------------------------------
// STAFF ENDPOINTS
// ---------------------------------------------------------------------------

const listEventMap = async (orderIds: string[]): Promise<Record<string, any[]>> => {
  const eventsByOrder: Record<string, any[]> = {};
  if (orderIds.length === 0) return eventsByOrder;
  const { data: events } = await getDb()
    .from('merch_events')
    .select('*')
    .in('order_id', orderIds)
    .order('created_at', { ascending: true });
  for (const ev of events || []) {
    const list = eventsByOrder[String(ev.order_id)] || [];
    list.push({
      id: String(ev.id),
      actor: String(ev.actor_email || ''),
      fromStatus: String(ev.from_status || ''),
      toStatus: String(ev.to_status || ''),
      note: String(ev.note || ''),
      createdAt: String(ev.created_at || '')
    });
    eventsByOrder[String(ev.order_id)] = list;
  }
  return eventsByOrder;
};

// GET /api/admin/merch/orders?status=&q=
export const adminListOrders = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canSeeMerch(auth.user)) {
      return fail(403, { success: false, error: 'ACCESS DENIED: Merchandise tab access is limited to the treasurer, procurement & logistics officer, and administrators.' });
    }
    const statusFilter = String(ctx.query.status || '').trim().toUpperCase();
    const q = String(ctx.query.q || '').trim().toLowerCase();
    const { data, error } = await getDb()
      .from('merch_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    let rows = data || [];
    if (statusFilter && statusFilter !== 'ALL') {
      rows = rows.filter((r: any) => String(r.status).toUpperCase() === statusFilter);
    }
    if (q) {
      rows = rows.filter((r: any) =>
        `${r.id} ${r.member_name} ${r.member_email} ${r.item_name} ${r.location}`.toLowerCase().includes(q)
      );
    }
    const orders = rows.map(mapOrderRow);
    const eventsByOrder = await listEventMap(orders.slice(0, 200).map(o => o.id));
    const counts = await getDb().from('merch_orders').select('status');
    const statusCounts: Record<string, number> = {};
    for (const row of counts.data || []) {
      const s = String((row as any).status || '');
      statusCounts[s] = (statusCounts[s] || 0) + 1;
    }
    return ok({
      success: true,
      data: { orders, events: eventsByOrder, statusCounts, permissions: { canApprove: canApprove(auth.user), canFulfil: canFulfil(auth.user), canCancel: canCancelStaff(auth.user) } }
    });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/merch/orders/:id
export const adminOrderDetail = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canSeeMerch(auth.user)) {
      return fail(403, { success: false, error: 'ACCESS DENIED: Merchandise tab access is limited.' });
    }
    const orderId = getParam(ctx, 'id').trim();
    const row = await loadOrderRow(orderId);
    if (!row) return fail(404, { success: false, error: 'Order not found.' });
    const eventsByOrder = await listEventMap([orderId]);
    return ok({
      success: true,
      data: {
        order: mapOrderRow(row),
        events: eventsByOrder[orderId] || [],
        permissions: { canApprove: canApprove(auth.user), canFulfil: canFulfil(auth.user), canCancel: canCancelStaff(auth.user) }
      }
    });
  } catch (err) {
    return errorResult(err);
  }
};

// GET /api/admin/merch/orders/:id/proof → {url} (5-min signed URL)
export const adminProofUrl = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canApprove(auth.user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Payment screenshots are only visible to the treasurer and administrators (data minimisation).'
      });
    }
    const orderId = getParam(ctx, 'id').trim();
    const row = await loadOrderRow(orderId);
    if (!row) return fail(404, { success: false, error: 'Order not found.' });
    if (!row.proof_path) return fail(404, { success: false, error: 'No payment proof has been uploaded for this order yet.' });
    const url = await getPrivateFileUrl(BUCKET_PROOFS, String(row.proof_path), 300);
    if (!url) return fail(502, { success: false, error: 'Could not create a secure link to the payment proof. Try again shortly.' });
    await logAudit({
      user: auth.user.name,
      userEmail: auth.user.email,
      action: 'VIEW_RECEIPT',
      receiptNumber: orderId,
      description: `${auth.user.name} viewed the payment proof for merch order ${orderId}.`
    });
    return ok({ success: true, data: { url } });
  } catch (err) {
    return errorResult(err);
  }
};

/**
 * Shared staff status transition (approve / reject / ready / deliver / cancel).
 * Approve additionally auto-issues the club receipt so the ledger stays
 * complete — the treasurer approves ONCE instead of approve-then-type.
 */
const staffTransition = async (
  ctx: HandlerCtx,
  action: 'approve' | 'reject' | 'ready' | 'deliver' | 'cancel'
): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;

    if (action === 'approve' || action === 'reject') {
      if (!canApprove(user)) {
        return fail(403, { success: false, error: 'ACCESS DENIED: Payment verification requires the treasurer (or an administrator).' });
      }
    } else if (action === 'ready' || action === 'deliver') {
      if (!canFulfil(user)) {
        return fail(403, { success: false, error: 'ACCESS DENIED: Delivery confirmation requires the procurement & logistics officer (or an administrator).' });
      }
    } else if (!canCancelStaff(user)) {
      return fail(403, { success: false, error: 'ACCESS DENIED: Cancelling orders requires the treasurer or an administrator.' });
    }

    const orderId = getParam(ctx, 'id').trim();
    const row = await loadOrderRow(orderId);
    if (!row) return fail(404, { success: false, error: 'Order not found.' });
    const fromStatus = String(row.status);
    const target = targetStatusForAction(action);
    if (!target || !canTransition(fromStatus, target)) {
      return fail(400, { success: false, error: `Cannot ${action} an order that is ${fromStatus}.` });
    }

    const reason = String(ctx.body?.reason || '').trim().slice(0, 300);
    if (action === 'reject' && reason.length < 3) {
      return fail(400, { success: false, error: 'A rejection reason is required (the member will see it).' });
    }
    if (action === 'cancel' && reason.length < 3) {
      return fail(400, { success: false, error: 'A cancellation reason is required.' });
    }
    const note = String(ctx.body?.note || '').trim().slice(0, 300);

    const nowIso = new Date().toISOString();
    const update: Record<string, unknown> = { status: target, updated_at: nowIso };
    if (action === 'approve') {
      update.approved_by = user.email;
      update.approved_at = nowIso;
    } else if (action === 'reject') {
      update.rejection_reason = reason;
    } else if (action === 'ready') {
      update.ready_by = user.email;
      update.ready_at = nowIso;
    } else if (action === 'deliver') {
      update.delivered_by = user.email;
      update.delivered_at = nowIso;
      update.delivery_note = note || reason || '';
    } else if (action === 'cancel') {
      update.cancelled_by = user.email;
      update.cancel_reason = reason;
    }

    const { data: updated, error: updErr } = await getDb()
      .from('merch_orders')
      .update(update)
      .eq('id', orderId)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);

    await recordEvent(orderId, user.email, fromStatus, target, reason || note || action);
    const auditActions: Record<string, string> = {
      approve: 'MERCH_PAYMENT_APPROVED',
      reject: 'MERCH_PAYMENT_REJECTED',
      ready: 'MERCH_READY',
      deliver: 'MERCH_DELIVERED',
      cancel: 'MERCH_CANCELLED'
    };
    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: auditActions[action],
      receiptNumber: orderId,
      description: `${user.name} marked merch order ${orderId} as ${target}${reason ? ` — ${reason}` : ''}.`
    });

    // Auto-issue the club receipt on approval (single ledger).
    let receiptNumber = '';
    if (action === 'approve') {
      try {
        const settings = await getSettings();
        const year = nowDateStr().slice(0, 4);
        const prefix = String(settings.receiptPrefix || 'SB').trim().toUpperCase() || 'SB';
        const memberEmail = String(row.member_email || '').trim().toLowerCase();
        const emailOk =
          memberEmail &&
          !memberEmail.endsWith('@basimbuzi.local') &&
          !(await isPlaceholderMemberEmail(memberEmail, row.member_name));
        receiptNumber = await nextReceiptNumber(`${prefix}-${year}`);
        const txRow = {
          receipt_number: receiptNumber,
          transaction_id: crypto.randomUUID(),
          member_id: String(row.member_id || ''),
          type: 'INFLOW',
          date: nowDateStr(),
          time: nowTimeStr(),
          payer_name: String(row.member_name || '').slice(0, 120),
          payee: null,
          category: MERCH_RECEIPT_CATEGORY,
          voucher_number: null,
          approved_by: null,
          phone: String(row.member_phone || '').slice(0, 30),
          email: emailOk ? memberEmail : '',
          amount: Math.max(0, Number(row.price_ugx) || 0),
          payment_purpose: `Merchandise — ${describeOrderItem(row)} · ${orderId}`.slice(0, 120),
          payment_method: 'Mobile Money',
          payment_reference: String(row.payment_reference || '').slice(0, 120),
          notes: `Auto-issued on merch order ${orderId} approval by ${user.email}.`,
          generated_by: 'Merch System',
          operator_email: user.email,
          payment_status: 'COMPLETED',
          email_status: emailOk ? 'PENDING' : 'NOT_PROVIDED',
          sync_status: null,
          created_at: nowIso
        };
        const { error: txErr } = await getDb().from('transactions').insert(txRow);
        if (txErr) throw new Error(txErr.message);
        await logAudit({
          user: user.name,
          userEmail: user.email,
          action: 'INFLOW_CREATED',
          receiptNumber,
          description: `Receipt ${receiptNumber} auto-issued for merch order ${orderId} (UGX ${Number(row.price_ugx).toLocaleString()}).`
        });

        if (emailOk && isEmailEnabled()) {
          const sent = await sendReceiptEmail(mapTxRow(txRow));
          const status = sent.status === 'ok' ? 'SENT' : sent.reason === 'QUOTA' ? 'QUOTA_EXCEEDED' : 'FAILED';
          await getDb().from('transactions').update({ email_status: status }).eq('receipt_number', receiptNumber);
          await logAudit({
            user: user.name,
            userEmail: user.email,
            action: sent.status === 'ok' ? 'EMAIL_SENT' : 'EMAIL_FAILED',
            receiptNumber,
            description:
              sent.status === 'ok'
                ? `Receipt ${receiptNumber} emailed to ${memberEmail} (via ${sent.provider || 'email'}${sent.fallbackUsed ? ' — fallback used' : ''}).`
                : `Receipt ${receiptNumber} email failed: ${describeEmailFailure(sent.reason)} (${sent.detail}).`
          });
        }
      } catch (txErr) {
        // The order is approved; a receipt problem must not roll the approval back.
        await logAudit({
          user: user.name,
          userEmail: user.email,
          action: 'MERCH_PAYMENT_APPROVED',
          receiptNumber: orderId,
          description: `WARNING: receipt auto-issue failed for merch order ${orderId}: ${txErr instanceof Error ? txErr.message : txErr}. Issue the receipt manually.`
        });
      }
    }

    // Member status emails + staff alerts.
    if (action === 'approve') {
      await sendStatusEmail('approved', updated, ['PROCUREMENT'], `Order ${orderId} payment verified — prepare the kit`);
    } else if (action === 'reject') {
      await sendStatusEmail('rejected', updated);
    } else if (action === 'ready') {
      await sendStatusEmail('ready', updated);
    } else if (action === 'deliver') {
      await sendStatusEmail('delivered', updated);
    }

    return ok({
      success: true,
      data: { order: mapOrderRow(updated), receiptNumber },
      message:
        action === 'approve'
          ? receiptNumber
            ? `Payment verified. Receipt ${receiptNumber} issued automatically.`
            : 'Payment verified. Receipt could not be auto-issued — please issue it manually.'
          : `Order marked as ${target}.`
    });
  } catch (err) {
    return errorResult(err);
  }
};

export const adminApproveOrder = (ctx: HandlerCtx) => staffTransition(ctx, 'approve');
export const adminRejectOrder = (ctx: HandlerCtx) => staffTransition(ctx, 'reject');
export const adminReadyOrder = (ctx: HandlerCtx) => staffTransition(ctx, 'ready');
export const adminDeliverOrder = (ctx: HandlerCtx) => staffTransition(ctx, 'deliver');
export const adminCancelOrder = (ctx: HandlerCtx) => staffTransition(ctx, 'cancel');

// GET /api/admin/merch/analytics?month=YYYY-MM
export const adminMerchAnalytics = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    if (!canSeeMerch(auth.user)) {
      return fail(403, { success: false, error: 'ACCESS DENIED: Merchandise analytics is limited to merch staff.' });
    }
    const month = String(ctx.query.month || '').trim();
    const { data: orders, error } = await getDb()
      .from('merch_orders')
      .select('member_id, item_name, size, price_ugx, status, created_at')
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    const { data: spend, error: spendErr } = await getDb()
      .from('transactions')
      .select('date, amount')
      .eq('type', 'OUTFLOW')
      .eq('category', MERCH_EXPENSE_CATEGORY)
      .limit(5000);
    if (spendErr) throw new Error(spendErr.message);
    const analytics = computeMerchAnalytics(orders || [], spend || [], /^\d{4}-\d{2}$/.test(month) ? month : undefined);
    return ok({ success: true, data: analytics });
  } catch (err) {
    return errorResult(err);
  }
};

// POST /api/admin/merch/supplier-payment {payee, amount, paymentMethod, paymentReference, description}
export const adminSupplierPayment = async (ctx: HandlerCtx): Promise<HandlerResult> => {
  try {
    const auth = await requireStaff(ctx);
    if (auth.ok === false) return auth.response;
    const user = auth.user;
    if (!canFulfil(user) && !canApprove(user)) {
      return fail(403, {
        success: false,
        error: 'ACCESS DENIED: Supplier payments are recorded by the procurement & logistics officer or the treasurer.'
      });
    }
    const payee = String(ctx.body?.payee || '').trim().slice(0, 120);
    const amount = Math.max(0, Number(ctx.body?.amount) || 0);
    const paymentMethod = String(ctx.body?.paymentMethod || 'Mobile Money').trim().slice(0, 60);
    const paymentReference = String(ctx.body?.paymentReference || '').trim().slice(0, 120);
    const description = String(ctx.body?.description || '').trim().slice(0, 300);
    if (payee.length < 2) return fail(400, { success: false, error: 'Enter the supplier / producer name.' });
    if (amount <= 0) return fail(400, { success: false, error: 'Enter a valid amount in UGX.' });

    const year = nowDateStr().slice(0, 4);
    const voucherNumber = await nextReceiptNumber(`EXP-${year}`);
    const now = new Date();
    const row = {
      receipt_number: voucherNumber,
      transaction_id: crypto.randomUUID(),
      member_id: null,
      type: 'OUTFLOW',
      date: nowDateStr(now),
      time: nowTimeStr(now),
      payer_name: payee,
      payee,
      category: MERCH_EXPENSE_CATEGORY,
      voucher_number: paymentReference ? paymentReference.slice(0, 60) : null,
      approved_by: user.name,
      phone: '',
      email: '',
      amount,
      payment_purpose: description ? `Merchandise production — ${description}`.slice(0, 120) : 'Merchandise production payment',
      payment_method: paymentMethod,
      payment_reference: paymentReference,
      notes: `Recorded from the Merchandise tab by ${user.email}.`,
      generated_by: user.name,
      operator_email: user.email,
      payment_status: 'COMPLETED',
      email_status: 'NOT_PROVIDED',
      sync_status: null,
      created_at: now.toISOString()
    };
    const { error: insErr } = await getDb().from('transactions').insert(row);
    if (insErr) throw new Error(insErr.message);

    await logAudit({
      user: user.name,
      userEmail: user.email,
      action: 'MERCH_SUPPLIER_PAYMENT',
      receiptNumber: voucherNumber,
      description: `${user.name} recorded merchandise production payment ${voucherNumber} of UGX ${amount.toLocaleString()} to ${payee}.`
    });

    // Awareness email to the treasurer (money leaving the club).
    try {
      if (isEmailEnabled()) {
        await notifyStaffRoles(
          ['TREASURER', 'OWNER'],
          `SC Basimbuzi merch supplier payment ${voucherNumber} — UGX ${amount.toLocaleString()}`,
          '',
          [
            `A merchandise production payment was recorded.`,
            `Voucher: ${voucherNumber}`,
            `Paid to: ${payee}`,
            `Amount: UGX ${amount.toLocaleString()}`,
            `Recorded by: ${user.name}`
          ].join('\n')
        );
      }
    } catch {}

    return ok({
      success: true,
      data: mapTxRow(row),
      message: `Supplier payment ${voucherNumber} recorded in the club ledger (category: ${MERCH_EXPENSE_CATEGORY}).`
    });
  } catch (err) {
    return errorResult(err);
  }
};
