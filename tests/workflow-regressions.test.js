import test from 'node:test';
import assert from 'node:assert/strict';
import { getRestaurantOperatingDate } from '../apps/api/src/utils/date.js';
import { activateTableSessionByStaff } from '../apps/api/src/services/restaurantService.js';
import { dbStore } from '../apps/api/src/db/repository.js';
import { ORDER_STATUS, SESSION_STATUS, ROLES } from '@qr-restaurant/shared';

// These tests never initialize Prisma or connect to a database.
test('shift operating date changes at Vietnamese midnight, independent of UTC midnight', () => {
  for (const [instant, expected] of [
    ['2026-12-15T16:59:59.999Z', '2026-12-15'],
    ['2026-12-15T17:00:00.000Z', '2026-12-16'],
    ['2026-12-31T17:30:00.000Z', '2027-01-01'],
    ['2028-02-28T17:00:00.000Z', '2028-02-29'],
  ]) assert.equal(getRestaurantOperatingDate(new Date(instant)), expected);
});

test('activating a table accepts its pending items without reviving cancelled items or changing other orders', async (t) => {
  const originalState = dbStore.state;
  const tx = {
    tableSessions: [{ id: 'pending-session', tableCode: 'QA', status: SESSION_STATUS.PENDING_ACTIVATION }],
    orders: [
      { id: 'pending-order', tableSessionId: 'pending-session', status: ORDER_STATUS.SUBMITTED },
      { id: 'cooking-order', tableSessionId: 'pending-session', status: ORDER_STATUS.PREPARING },
      { id: 'other-order', tableSessionId: 'other-session', status: ORDER_STATUS.SUBMITTED },
    ],
    orderItems: [
      { id: 'pending-item', orderId: 'pending-order', status: ORDER_STATUS.SUBMITTED },
      { id: 'cancelled-item', orderId: 'pending-order', status: ORDER_STATUS.CANCELLED, updatedAt: 'old' },
      { id: 'cooking-item', orderId: 'cooking-order', status: ORDER_STATUS.PREPARING },
      { id: 'other-item', orderId: 'other-order', status: ORDER_STATUS.SUBMITTED },
    ],
    auditLogs: [],
  };
  t.mock.method(dbStore, 'withTransaction', async (run) => run(tx));
  const session = await activateTableSessionByStaff({
    tableSessionId: 'pending-session', actorUser: { id: 'cashier', roleCode: ROLES.CASHIER_STAFF },
  });
  assert.equal(session.status, SESSION_STATUS.ACTIVE);
  assert.equal(tx.orders[0].status, ORDER_STATUS.ACCEPTED);
  assert.equal(tx.orderItems[0].status, ORDER_STATUS.ACCEPTED);
  assert.equal(tx.orderItems[0].updatedAt, tx.orders[0].acceptedAt);
  assert.equal(tx.orderItems[1].status, ORDER_STATUS.CANCELLED);
  assert.equal(tx.orderItems[1].updatedAt, 'old');
  assert.equal(tx.orders[1].status, ORDER_STATUS.PREPARING);
  assert.equal(tx.orderItems[2].status, ORDER_STATUS.PREPARING);
  assert.equal(tx.orders[2].status, ORDER_STATUS.SUBMITTED);
  assert.equal(tx.orderItems[3].status, ORDER_STATUS.SUBMITTED);
  assert.equal(dbStore.state, originalState);
});
