import test from 'node:test';
import assert from 'node:assert/strict';
import { dbStore } from '../apps/api/src/db/repository.js';
import { recordShiftCashDrawerMovement } from '../apps/api/src/services/restaurantService.js';

test('cash inflows, expenses and transfers record the same signed amount in the drawer and ledger', async (t) => {
  const state = structuredClone(dbStore.state);
  state.shifts = [{ id: 'shift', status: 'OPEN', openingCashBalanceVnd: 500000, confirmedNetCashCollectionsVnd: 0,
    otherCashInflowsVnd: 0, cashRefundsVnd: 0, authorizedCashExpensesVnd: 0, cashTransfersOutVnd: 0, expectedClosingCashVnd: 500000 }];
  t.mock.method(dbStore, 'withTransaction', async (run) => run(state));
  for (const [movementType, amountVnd, signed] of [['CASH_INFLOW_OTHER', 1000, 1000], ['CASH_EXPENSE', 2000, -2000], ['CASH_TRANSFER_OUT', 3000, -3000]]) {
    const result = await recordShiftCashDrawerMovement({ shiftId: 'shift', movementType, amountVnd, reasonVi: 'Kiểm tra thu chi', actorUser: { id: 'manager', roleCode: 'MANAGER' } });
    const entry = state.ledgerEntries.at(-1);
    assert.equal(entry.amountSignedVnd, signed); assert.equal(result.movement.amountSignedVnd, signed);
    assert.equal(entry.accountBucket, 'CASH_DRAWER'); assert.equal(entry.shiftId, 'shift');
  }
  const movements = state.cashMovements.reduce((sum, row) => sum + row.amountSignedVnd, 0);
  assert.equal(state.ledgerEntries.reduce((sum, row) => sum + row.amountSignedVnd, 0), movements);
  assert.equal(state.shifts[0].expectedClosingCashVnd, 500000 + movements);
});
