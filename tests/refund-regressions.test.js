import test from 'node:test';
import assert from 'node:assert/strict';
import { dbStore } from '../apps/api/src/db/repository.js';
import { issuePostPaymentRefund } from '../apps/api/src/services/restaurantService.js';

test('cash refunds preserve drawer arithmetic, reject invalid input and replay safely', async (t) => {
  const original = dbStore.state;
  const state = structuredClone(original);
  state.shifts = [{ id: 'refund-shift', status: 'OPEN', openingCashBalanceVnd: 500000,
    confirmedNetCashCollectionsVnd: 0, otherCashInflowsVnd: 0, cashRefundsVnd: 0,
    authorizedCashExpensesVnd: 0, cashTransfersOutVnd: 0, actualCountedCashVnd: null,
    expectedClosingCashVnd: 500000 }];
  state.bills = [{ id: 'refund-bill', status: 'PAID', paidAmountVnd: 120000, refundedAmountVnd: 0 }];
  dbStore.state = state;
  t.after(() => { dbStore.state = original; });
  // No Prisma initialization or database writes in this suite.
  t.mock.method(dbStore, 'withTransaction', async (run) => run(state));
  const request = { billId: 'refund-bill', reasonVi: 'Kiểm tra hoàn tiền', paymentChannel: 'CASH', actorUser: { id: 'manager', roleCode: 'MANAGER' } };
  for (const invalid of [
    { refundAmountVnd: 1000.5 }, { refundAmountVnd: 0 }, { refundAmountVnd: -1000 },
    { refundAmountVnd: 120001 }, { refundAmountVnd: 1000, paymentChannel: 'INVALID' },
  ]) {
    const before = structuredClone(state);
    await assert.rejects(issuePostPaymentRefund({ ...request, ...invalid }));
    assert.deepEqual(state, before);
  }
  const partial = await issuePostPaymentRefund({ ...request, refundAmountVnd: 30000, idempotencyKey: 'refund-partial' });
  assert.equal(partial.bill.status, 'REFUNDED_PARTIAL');
  assert.equal(partial.shiftExpectedCashVnd, 470000);
  const replay = await issuePostPaymentRefund({ ...request, refundAmountVnd: 30000, idempotencyKey: 'refund-partial' });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(state.refundsAndAdjustments.length, 1);
  await assert.rejects(issuePostPaymentRefund({ ...request, refundAmountVnd: 90000, idempotencyKey: 'refund-partial' }), /đã được xử lý với thông tin khác/);
  const full = await issuePostPaymentRefund({ ...request, refundAmountVnd: 90000, idempotencyKey: 'refund-remaining' });
  assert.equal(full.bill.status, 'REFUNDED_FULL');
  assert.equal(full.bill.refundedAmountVnd, 120000);
  assert.equal(full.shiftExpectedCashVnd, 380000);
  assert.equal(state.ledgerEntries.filter((entry) => entry.accountBucket === 'CASH_DRAWER').reduce((sum, entry) => sum + entry.amountSignedVnd, 0), -120000);
  assert.equal(state.cashMovements.reduce((sum, movement) => sum + movement.amountSignedVnd, 0), -120000);
  await assert.rejects(issuePostPaymentRefund({ ...request, refundAmountVnd: 1 }));
});
