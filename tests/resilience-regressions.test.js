import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../apps/api/src/app.js';
import { dbStore } from '../apps/api/src/db/repository.js';
import { signStaffToken } from '../apps/api/src/middleware/auth.js';
import { activateTableSessionByStaff, applyBillDiscount, cancelSingleOrderItem, unlockBillForAddOnOrder, updateOrderStatus, scanTableQrOrLoadSession } from '../apps/api/src/services/restaurantService.js';

// Route/service regressions with isolated state; never initialize Prisma or write to a database.
function fixture(t) {
  const original = dbStore.state;
  const state = structuredClone(original);
  state.tableSessions = [{ id: 'session', tableId: 'table', tableCode: 'QA', customerAccessToken: 'private-session-token', status: 'ACTIVE' }];
  state.tables = [{ id: 'table', tableCode: 'QA', status: 'OCCUPIED' }];
  state.bills = [{ id: 'bill', tableSessionId: 'session', status: 'OPEN_DRAFT', balanceDueVnd: 30000 }];
  state.users = [{ id: 'manager', username: 'qa-manager', roleCode: 'MANAGER', isActive: true }];
  state.shifts = [{ id: 'shift', status: 'OPEN' }];
  dbStore.state = state;
  t.after(() => { dbStore.state = original; });
  t.mock.method(dbStore, 'ensureConnected', async () => {});
  t.mock.method(dbStore, 'withReadSnapshot', async (run) => run());
  t.mock.method(dbStore, 'initDatabaseConnection', async () => { throw new Error('Database access is forbidden in this unit suite'); });
  t.mock.method(dbStore, 'withTransaction', async (run) => run(state));
  return { state, app: createApp(), token: signStaffToken(state.users[0]) };
}

test('cached orders still require the correct customer token and unchanged request', async (t) => {
  const { state, app } = fixture(t);
  const items = [{ menuItemId: 'dish', quantity: 1 }];
  dbStore.saveIdempotency(state, 'order-key', 'order:session', 201, { order: { id: 'order', items, noteVi: null }, bill: state.bills[0] });
  const body = { tableSessionId: 'session', items, idempotencyKey: 'order-key' };
  await request(app).post('/api/v1/customer/orders').set('x-customer-session-token', 'wrong-token').send(body).expect(403);
  const changed = await request(app).post('/api/v1/customer/orders').set('x-customer-session-token', 'private-session-token').send({ ...body, items: [{ menuItemId: 'dish', quantity: 2 }] });
  assert.equal(changed.status, 409);
  await request(app).post('/api/v1/customer/orders').set('x-customer-session-token', 'private-session-token').send(body).expect(200);
});

test('legacy declaration replays cannot leak across sessions and reject a changed amount', async (t) => {
  const { state, app } = fixture(t);
  dbStore.saveIdempotency(state, 'declaration-key', 'cash_declaration', 201, { declaration: { id: 'declaration', tableSessionId: 'session', declaredCashTenderedVnd: 50000, customerHandoverConfirmed: true } });
  const body = { tableSessionId: 'session', idempotencyKey: 'declaration-key', declaredCashAmountVnd: 50000 };
  await request(app).post('/api/v1/customer/payments/cash-declaration').set('x-customer-session-token', 'wrong-token').send(body).expect(403);
  await request(app).post('/api/v1/customer/payments/cash-declaration').set('x-customer-session-token', 'private-session-token').send({ ...body, declaredCashAmountVnd: 60000 }).expect(409);
  await request(app).post('/api/v1/customer/payments/cash-declaration').set('x-customer-session-token', 'private-session-token').send(body).expect(200);
  state.tableSessions[0].id = 'another-session';
  await request(app).post('/api/v1/customer/payments/cash-declaration').set('x-customer-session-token', 'private-session-token').send({ ...body, tableSessionId: 'another-session' }).expect(409);
});

test('cash replay is bound to its bill and actual received/change amounts', async (t) => {
  const { state, app, token } = fixture(t);
  dbStore.saveIdempotency(state, 'cash-key', 'staff_cash_confirmation', 200, { bill: { id: 'bill' }, confirmation: { declarationId: null, actualCashReceivedVnd: 50000, actualChangeReturnedVnd: 20000 } });
  const body = { billId: 'bill', actualCashReceivedVnd: 50000, actualChangeReturnedVnd: 20000, idempotencyKey: 'cash-key' };
  await request(app).post('/api/v1/payments/cash-confirmation').set('Authorization', `Bearer ${token}`).send({ ...body, billId: 'other-bill' }).expect(409);
  await request(app).post('/api/v1/payments/cash-confirmation').set('Authorization', `Bearer ${token}`).send({ ...body, actualCashReceivedVnd: 51000, actualChangeReturnedVnd: 21000 }).expect(409);
  await request(app).post('/api/v1/payments/cash-confirmation').set('Authorization', `Bearer ${token}`).send(body).expect(200);
});

test('repeated activation cannot reopen a session already checking out', async (t) => {
  const { state } = fixture(t);
  state.tableSessions[0].status = 'PAYMENT_IN_PROGRESS';
  const before = structuredClone(state);
  await activateTableSessionByStaff({ tableSessionId: 'session', actorUser: state.users[0] });
  assert.deepEqual(state, before);
});

test('refunded bills remain immutable to cancellation discount and unlock', async (t) => {
  const { state } = fixture(t);
  state.bills[0].status = 'REFUNDED_FULL';
  state.orders = [{ id: 'order', tableSessionId: 'session', status: 'SERVED' }];
  state.orderItems = [{ id: 'item', orderId: 'order', status: 'SERVED' }];
  const actorUser = state.users[0], before = structuredClone(state);
  const denied = (error) => error.statusCode === 409;
  await assert.rejects(updateOrderStatus({ orderId: 'order', newStatus: 'CANCELLED', cancelReason: 'Không sửa lịch sử đã thu', actorUser }), denied);
  await assert.rejects(cancelSingleOrderItem({ orderItemId: 'item', cancelReason: 'Không sửa lịch sử đã thu', actorUser }), denied);
  await assert.rejects(applyBillDiscount({ billId: 'bill', discountVnd: 1000, discountReason: 'Không sửa lịch sử đã thu', actorUser }), denied);
  await assert.rejects(unlockBillForAddOnOrder({ tableSessionId: 'session', customerAccessToken: 'private-session-token' }), denied);
  assert.deepEqual(state, before);
});

test('a closed receipt is returned only to its customer without reopening the session', async (t) => {
  const { state } = fixture(t);
  state.tableSessions[0].status = 'CLOSED'; state.bills[0].status = 'PAID'; state.bills[0].paidAmountVnd = 30000;
  await assert.rejects(scanTableQrOrLoadSession({ existingSessionId: 'session', existingAccessToken: 'wrong-token' }), (error) => error.statusCode === 403 && !error.details);
  await assert.rejects(scanTableQrOrLoadSession({ existingSessionId: 'session', existingAccessToken: 'private-session-token' }), (error) => error.statusCode === 410 && error.details.receipt.bill.status === 'PAID');
  assert.equal(state.tableSessions[0].status, 'CLOSED');
});

test('private receipt and authorization responses cannot be cached after payment or refund', async (t) => {
  const { state, app } = fixture(t);
  state.tableSessions[0].status = 'CLOSED'; state.bills[0].status = 'PAID'; state.bills[0].paidAmountVnd = 60000;
  const receipt = () => request(app).get('/api/v1/customer/table-session/session').set('x-customer-session-token', 'private-session-token');
  const paid = await receipt().expect(410).expect('Cache-Control', 'no-store');
  assert.equal(paid.body.error.details.receipt.bill.status, 'PAID');
  state.bills[0].status = 'REFUNDED_PARTIAL'; state.bills[0].refundedAmountVnd = 20000;
  const refunded = await receipt().expect(410).expect('Cache-Control', 'no-store');
  assert.equal(refunded.body.error.details.receipt.bill.refundedAmountVnd, 20000);
  await request(app).get('/api/v1/customer/table-session/session').set('x-customer-session-token', 'wrong').expect(403).expect('Cache-Control', 'no-store');
  await request(app).get('/api/v1/auth/me').expect(401).expect('Cache-Control', 'no-store');
});
