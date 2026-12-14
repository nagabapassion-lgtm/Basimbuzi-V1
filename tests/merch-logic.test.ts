/**
 * Merch order lifecycle logic tests (Phase D) — hermetic, no DB.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  computeMerchAnalytics,
  describeOrderItem,
  memberCanCancelFrom,
  parseProofDataUrl,
  targetStatusForAction,
  validateLocation,
  validateShirtName,
  validateShirtNumber,
  MERCH_EXPENSE_CATEGORY
} from '../lib/backend/merch-logic';

describe('Merch order lifecycle transitions', () => {
  test('happy path ends at DELIVERED', () => {
    assert.equal(canTransition('PLACED', 'PAYMENT_SUBMITTED'), true);
    assert.equal(canTransition('PAYMENT_SUBMITTED', 'PAYMENT_APPROVED'), true);
    assert.equal(canTransition('PAYMENT_APPROVED', 'READY'), true);
    assert.equal(canTransition('READY', 'DELIVERED'), true);
    assert.equal(canTransition('DELIVERED', 'PLACED'), false);
  });

  test('rejection allows a member to re-upload and try again', () => {
    assert.equal(canTransition('PAYMENT_SUBMITTED', 'REJECTED'), true);
    assert.equal(canTransition('REJECTED', 'PAYMENT_SUBMITTED'), true);
    assert.equal(canTransition('REJECTED', 'PAYMENT_APPROVED'), false);
  });

  test('cancelled is terminal; approval cannot be cancelled after delivery', () => {
    assert.equal(canTransition('PAYMENT_SUBMITTED', 'CANCELLED'), true);
    assert.equal(canTransition('PAYMENT_APPROVED', 'CANCELLED'), true);
    assert.equal(canTransition('DELIVERED', 'CANCELLED'), false);
    assert.equal(canTransition('CANCELLED', 'PAYMENT_SUBMITTED'), false);
  });

  test('actions map onto the correct target statuses', () => {
    assert.equal(targetStatusForAction('approve'), 'PAYMENT_APPROVED');
    assert.equal(targetStatusForAction('reject'), 'REJECTED');
    assert.equal(targetStatusForAction('ready'), 'READY');
    assert.equal(targetStatusForAction('deliver'), 'DELIVERED');
    assert.equal(targetStatusForAction('proof_upload'), 'PAYMENT_SUBMITTED');
    assert.equal(targetStatusForAction('cancel'), 'CANCELLED');
    assert.equal(targetStatusForAction('nonsense'), null);
  });

  test('members can self-cancel only before verification', () => {
    assert.deepEqual(memberCanCancelFrom, ['PLACED', 'PAYMENT_SUBMITTED', 'REJECTED']);
    assert.equal(memberCanCancelFrom.includes('PAYMENT_APPROVED'), false);
  });
});

describe('Merch order validation', () => {
  test('shirt name accepts letters/spaces and rejects junk', () => {
    assert.equal(validateShirtName('').status, 'ok');
    assert.equal(validateShirtName('BASIMBUZI').status, 'ok');
    assert.equal(validateShirtName("D'Angelo O.'Niel").status, 'ok');
    const tooLong = validateShirtName('A'.repeat(21));
    assert.equal(tooLong.status, 'error');
    assert.equal(validateShirtName('Hack<script>').status, 'error');
  });

  test('shirt number accepts 15-99 only', () => {
    assert.equal(validateShirtNumber('').status, 'ok');
    assert.equal((validateShirtNumber('15') as any).value, 15);
    assert.equal((validateShirtNumber('99') as any).value, 99);
    assert.equal(validateShirtNumber('14').status, 'error');
    assert.equal(validateShirtNumber('0').status, 'error');
    assert.equal(validateShirtNumber('100').status, 'error');
    assert.equal(validateShirtNumber('abc').status, 'error');
  });

  test('location is required (3+ chars)', () => {
    assert.equal(validateLocation('Makerere, Mitchell Hall').status, 'ok');
    assert.equal(validateLocation('ab').status, 'error');
    assert.equal(validateLocation('').status, 'error');
  });

  test('payment proof accepts image/PDF data URLs and enforces the size cap', () => {
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const png = parseProofDataUrl(tinyPng);
    assert.equal(png.status, 'ok');
    assert.equal((png as any).ext, 'png');

    assert.equal(parseProofDataUrl('').status, 'error');
    assert.equal(parseProofDataUrl('https://not-a-data-url.png').status, 'error');
    assert.equal(parseProofDataUrl('data:text/html;base64,PGh0bWw+').status, 'error');

    const big = `data:image/jpeg;base64,${'A'.repeat(6 * 1024 * 1024)}`;
    assert.equal(parseProofDataUrl(big).status, 'error');
  });
});

describe('Merch analytics math', () => {
  test('revenue counts approved/ready/delivered only; margin = in - out', () => {
    const orders = [
      { member_id: 'M1', item_name: 'Full Kit', size: 'L', price_ugx: 90000, status: 'PAYMENT_APPROVED', created_at: '2026-12-01' },
      { member_id: 'M2', item_name: 'Full Kit', size: 'M', price_ugx: 90000, status: 'DELIVERED', created_at: '2026-12-02' },
      { member_id: 'M3', item_name: 'Match Shirt', size: 'L', price_ugx: 50000, status: 'PAYMENT_SUBMITTED', created_at: '2026-12-03' },
      { member_id: 'M4', item_name: 'Match Shirt', size: 'S', price_ugx: 50000, status: 'CANCELLED', created_at: '2026-12-04' }
    ];
    const spend = [{ date: '2026-12-05', amount: 120000 }];
    const a = computeMerchAnalytics(orders, spend);
    assert.equal(a.totalOrders, 4);
    assert.equal(a.statusCounts.PAYMENT_APPROVED, 1);
    assert.equal(a.statusCounts.DELIVERED, 1);
    assert.equal(a.statusCounts.PAYMENT_SUBMITTED, 1);
    assert.equal(a.statusCounts.CANCELLED, 1);
    assert.equal(a.revenueUgx, 180000);
    assert.equal(a.supplierSpendUgx, 120000);
    assert.equal(a.marginUgx, 60000);
    assert.equal(a.distinctMembers, 4);
    // Cancelled orders are not counted as units; sizes make separate buckets.
    assert.equal(a.unitsByItem.length, 3);
    assert.equal(a.unitsByItem.reduce((s, u) => s + u.units, 0), 3);
    assert.equal(a.unitsByItem.every(u => u.itemName !== 'Match Shirt' || u.size !== 'S'), true);
  });

  test('month filter limits both money-in and money-out', () => {
    const orders = [
      { member_id: 'M1', item_name: 'X', size: 'M', price_ugx: 10000, status: 'DELIVERED', created_at: '2026-11-20' },
      { member_id: 'M2', item_name: 'X', size: 'L', price_ugx: 20000, status: 'DELIVERED', created_at: '2026-12-01' }
    ];
    const spend = [{ date: '2026-11-25', amount: 5000 }, { date: '2026-12-10', amount: 15000 }];
    const a = computeMerchAnalytics(orders, spend, '2026-12');
    assert.equal(a.revenueUgx, 20000);
    assert.equal(a.supplierSpendUgx, 15000);
    assert.equal(a.marginUgx, 5000);
    assert.equal(a.totalOrders, 1);
  });

  test('expense category constant is stable (ledger + analytics + UI must agree)', () => {
    assert.equal(MERCH_EXPENSE_CATEGORY, 'Merchandise Production');
  });
});

describe('Merch email/order description', () => {
  test('describes item with size and optional printing', () => {
    assert.equal(describeOrderItem({ item_name: 'Full Kit', size: 'L' }), 'Full Kit (L)');
    assert.equal(
      describeOrderItem({ item_name: 'Match Shirt', size: 'M', shirt_name: 'BRIAN', shirt_number: 7 }),
      'Match Shirt (M) — print: BRIAN 7'
    );
    assert.equal(describeOrderItem({ item_name: 'Scarf', size: '', shirt_number: 0 }), 'Scarf');
  });
});
