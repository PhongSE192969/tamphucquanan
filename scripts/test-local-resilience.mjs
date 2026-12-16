// Explicit, additive E2E test against the existing local application. No deletes or reseeding.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';

const root = path.resolve(import.meta.dirname, '..');
const config = dotenv.parse(fs.readFileSync(path.join(root, '.env')));
const secrets = dotenv.parse(fs.readFileSync(path.join(root, '.env.local')));
const database = new URL(config.DATABASE_URL);
assert.ok(process.argv.includes('--run'), 'Pass --run to create and retain local test transactions.');
assert.ok(config.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production');
assert.ok(['127.0.0.1', 'localhost'].includes(database.hostname) && database.port === '5433' && database.pathname === '/qr_restaurant');
const db = new PrismaClient({ datasources: { db: { url: config.DATABASE_URL } } });
const origin = 'http://127.0.0.1:3000';
const resumeAt = process.argv.indexOf('--resume');
const resumeId = resumeAt >= 0 ? process.argv[resumeAt + 1] : null;
if (resumeId) assert.match(resumeId, /^[a-f0-9]{8}$/);
const runId = resumeId || crypto.randomUUID().slice(0, 8);
const key = (name) => `resilience-${runId}-${name}`;
const checks = [];
let resources = { shifts: [], bills: [], tables: [] };
const reportDir = path.join(os.homedir(), 'AppData', 'Local', 'TamPhuc', 'qa');
fs.mkdirSync(reportDir, { recursive: true });
const reportFile = path.join(reportDir, `resilience-${runId}.json`);
if (resumeId) {
  const previous = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  assert.equal(previous.completed, false, 'This run already completed; its report was preserved.');
  resources = previous.resources;
}
const sockets = [];
let proxy;
let nextFault = null;
let forwarded = 0;

async function request(endpoint, { token, customer, body, method, expected = [200], viaProxy = false } = {}) {
  const response = await fetch(`${viaProxy ? proxyOrigin : origin}/api/v1${endpoint}`, {
    method: method || (body ? 'POST' : 'GET'), signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(customer ? { 'x-customer-session-token': customer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  assert.ok(expected.includes(response.status), `${endpoint.split('?')[0]}: HTTP ${response.status} ${payload.error?.code || ''}`);
  return { status: response.status, data: payload.data, error: payload.error };
}
async function checked(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`); }
async function login(role) {
  return (await request('/auth/login', { body: { username: secrets[`LOCAL_${role}_USERNAME`], password: secrets[`LOCAL_${role}_PASSWORD`] } })).data.token;
}
const customerOptions = (session, body) => ({ customer: session.customerAccessToken, body: { tableSessionId: session.id, ...body } });
const payments = (bill) => db.paymentTransaction.count({ where: { billId: bill.id } });
const declaration = (session, amount, name) => request('/customer/payments/cash-declaration', { ...customerOptions(session, { declaredCashAmountVnd: amount, customerHandoverConfirmed: true, idempotencyKey: key(name) }), expected: [200, 201] });
const event = (client, name) => once(client, name, { signal: AbortSignal.timeout(6000) });
let proxyOrigin;

try {
  let health;
  for (let attempt = 0; attempt < 10; attempt++) {
    try { health = (await request('/health')).data; break; }
    catch (error) { if (attempt === 9) throw error; await delay(500); }
  }
  assert.equal(health.service, 'qr-smart-restaurant-api'); assert.equal(health.supabaseConnected, true);
  const [manager, cashier, owner, kitchen] = await Promise.all(['MANAGER', 'CASHIER', 'OWNER', 'KITCHEN'].map(login));
  const active = (await request('/shifts', { token: manager })).data.activeShift;
  assert.ok(resumeId ? active?.id === resources.shifts[0] && active.cashierNote?.includes(runId) : !active, 'An unrelated open shift was preserved.');
  const allTables = (await request('/tables', { token: manager })).data.tables;
  const idleTables = allTables.filter((table) => table.status === 'IDLE' && !table.activeSession);
  const resumeSession = resumeId ? await db.bill.findUnique({ where: { id: resources.bills[0] }, select: { tableCode: true } }) : null;
  const tables = resources.tables?.length ? resources.tables.map((id) => allTables.find((table) => table.id === id)) : resumeId ? [allTables.find((table) => table.tableCode === resumeSession.tableCode), ...idleTables.slice(0, 4)] : idleTables;
  resources.tables = tables.slice(0, 5).map((table) => table.id);
  assert.ok(tables.length >= 5, 'Five idle tables are required; existing sessions were preserved.');
  const menu = (await request('/customer/menu')).data;
  const restaurant = await db.restaurant.findFirst({ select: { taxRatePercent: true, serviceChargePercent: true } });
  assert.equal(restaurant.taxRatePercent, 0); assert.equal(restaurant.serviceChargePercent, 0);
  const dish = (price) => { const item = menu.items.find((row) => row.priceVnd === price && row.availabilityStatus === 'AVAILABLE'); assert.ok(item, `Available dish ${price} required`); return item; };
  const [d30, d35, d55, d45] = [30000, 35000, 55000, 45000].map(dish);
  assert.equal(await db.bankAccountConfig.count({ where: { isActive: true } }), 0, 'This run checks missing-bank rejection; configured bank accounts were preserved.');
  const previousShifts = await db.shift.findMany({ where: { lockedAt: { not: null } }, orderBy: { id: 'asc' } });
  const first = resumeId ? await db.shift.findUnique({ where: { id: resources.shifts[0] } }) : (await request('/shifts/open', { token: cashier, body: { shiftNameVi: 'Ca kiểm tra kết nối', openingCashBalanceVnd: 1000000, cashierNote: `Kiểm thử đồng thời và mất mạng ${runId}` }, expected: [201] })).data.shift;
  if (!resources.shifts.includes(first.id)) resources.shifts.push(first.id);

  // A real HTTP fault proxy: the upstream application and database are never mocked.
  proxy = http.createServer(async (incoming, outgoing) => {
    const mode = nextFault; nextFault = null;
    try {
      const chunks = []; for await (const chunk of incoming) chunks.push(chunk);
      if (mode === 'before') { outgoing.destroy(); return; }
      forwarded++;
      const headers = { ...incoming.headers }; delete headers.host; delete headers['content-length'];
      const upstream = await fetch(`${origin}${incoming.url}`, { method: incoming.method, headers, body: Buffer.concat(chunks), signal: AbortSignal.timeout(12000) });
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (mode === 'after') { outgoing.destroy(); return; }
      outgoing.writeHead(upstream.status, { 'Content-Type': 'application/json' }); outgoing.end(bytes);
    } catch { outgoing.destroy(); }
  });
  proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening'); proxyOrigin = `http://127.0.0.1:${proxy.address().port}`;
  async function lost(mode, endpoint, options) {
    const before = forwarded; nextFault = mode;
    await assert.rejects(request(endpoint, { ...options, viaProxy: true }));
    assert.equal(forwarded - before, mode === 'before' ? 0 : 1);
  }
  async function scan(table, parallel = 1) {
    const result = await Promise.all(Array.from({ length: parallel }, () => request('/customer/table-session/scan', { body: { tableCode: table.tableCode, qrSecretToken: table.qrSecretToken } })));
    assert.equal(new Set(result.map((row) => row.data.session.id)).size, 1);
    const bundle = result[0].data; if (!resources.bills.includes(bundle.bill.id)) resources.bills.push(bundle.bill.id); return bundle;
  }
  async function order(session, items, name, options = {}) {
    return request('/customer/orders', { ...customerOptions(session, { items, noteVi: `Kiểm thử kết nối ${runId}`, idempotencyKey: key(name) }), expected: [200, 201], ...options });
  }
  async function serve(session) {
    await request(`/tables/sessions/${session.id}/activate`, { token: cashier, body: {} });
    const rows = (await request('/orders', { token: kitchen })).data.orders.filter((row) => row.tableSessionId === session.id && !['CANCELLED', 'SERVED'].includes(row.status));
    for (const row of rows) for (const status of ['PREPARING', 'READY', 'SERVED']) await request(`/orders/${row.id}/status`, { token: kitchen, method: 'PATCH', body: { status } });
  }
  const a = await scan(tables[0], 8);
  checks.push('8 concurrent QR scans create one session');
  let orderA;
  await checked('8 concurrent order submissions create one order', async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, () => order(a.session, [{ menuItemId: d30.id, quantity: 4 }], 'order-a')));
    assert.equal(new Set(rows.map((row) => row.data.order.id)).size, 1); orderA = rows[0].data.order;
    assert.equal(await db.order.count({ where: { tableSessionId: a.session.id, idempotencyKey: key('order-a') } }), 1);
  });
  await checked('order replay checks session token and payload', async () => {
    await order(a.session, [], 'order-a', { customer: 'invalid', expected: [403] });
    await order(a.session, [{ menuItemId: d30.id, quantity: 5 }], 'order-a', { expected: [409] });
  });
  await checked('lost order request before forwarding leaves no order; retry succeeds once', async () => {
    const opts = customerOptions(a.session, { items: [{ menuItemId: d35.id, quantity: 1 }], noteVi: 'Kiểm thử mất mạng trước khi gửi', idempotencyKey: key('order-before') });
    const count = await db.order.count({ where: { tableSessionId: a.session.id } });
    await lost('before', '/customer/orders', opts); assert.equal(await db.order.count({ where: { tableSessionId: a.session.id } }), count);
    await request('/customer/orders', { ...opts, expected: [200, 201] });
  });
  let cancelOrder;
  await checked('lost order response after commit replays without creating another order', async () => {
    const opts = customerOptions(a.session, { items: [{ menuItemId: d55.id, quantity: 1 }], noteVi: 'Kiểm thử mất phản hồi đơn', idempotencyKey: key('order-after') });
    await lost('after', '/customer/orders', opts);
    cancelOrder = (await request('/customer/orders', opts)).data.order;
    assert.equal(await db.order.count({ where: { tableSessionId: a.session.id } }), 3);
  });
  await checked('item sold out after selection is rejected; original availability restored', async () => {
    try {
      await request(`/menu/items/${d45.id}/availability`, { token: kitchen, method: 'PATCH', body: { availabilityStatus: 'TEMP_UNAVAILABLE', reasonNote: 'Kiểm thử khách chọn món vừa hết' } });
      await order(a.session, [{ menuItemId: d45.id, quantity: 1 }], 'sold-out', { expected: [409] });
    } finally {
      await request(`/menu/items/${d45.id}/availability`, { token: kitchen, method: 'PATCH', body: { availabilityStatus: d45.availabilityStatus, reasonNote: 'Khôi phục sau kiểm thử' } });
    }
  });
  await serve(a.session);
  const initial = await Promise.all(Array.from({ length: 8 }, () => declaration(a.session, 300000, 'declare-a')));
  let stale = initial[0].data.declaration;
  await checked('8 simultaneous declarations create one record', async () => {
    assert.equal(new Set(initial.map((row) => row.data.declaration.id)).size, 1);
    assert.equal(await db.customerCashDeclaration.count({ where: { tableSessionId: a.session.id } }), 1);
  });
  await checked('declaration replay checks session token and original amount', async () => {
    await request('/customer/payments/cash-declaration', { ...customerOptions(a.session, { declaredCashAmountVnd: 300000, idempotencyKey: key('declare-a') }), customer: 'invalid', expected: [403] });
    await declaration(a.session, 400000, 'declare-a').then(() => assert.fail('changed declaration accepted'), (error) => assert.match(error.message, /HTTP 409/));
  });
  await checked('checkout blocks add-ons; cancelling a billed item and discount invalidate old declarations', async () => {
    await order(a.session, [{ menuItemId: d30.id, quantity: 1 }], 'blocked-add-on', { expected: [409] });
    await request(`/orders/items/${cancelOrder.items[0].id}/cancel`, { token: kitchen, body: { cancelReason: 'Khách đổi ý trước khi thu tiền', markMenuItemOutOfStock: false } });
    await request(`/bills/${a.bill.id}/discount`, { token: cashier, body: { discountVnd: 5000, discountReason: 'Kiểm thử' }, expected: [403] });
    await request(`/bills/${a.bill.id}/discount`, { token: manager, body: { discountVnd: 5000.5, discountReason: 'Kiểm thử' }, expected: [400] });
    await request(`/bills/${a.bill.id}/discount`, { token: manager, body: { discountVnd: 5000, discountReason: 'Giảm giá kiểm thử' } });
    await request('/payments/cash-confirmation', { token: cashier, body: { billId: a.bill.id, declarationId: stale.id, actualCashReceivedVnd: 300000, actualChangeReturnedVnd: 150000, idempotencyKey: key('stale-cash') }, expected: [409] });
    assert.equal(await payments(a.bill), 0);
  });
  const fresh = (await declaration(a.session, 300000, 'declare-fresh')).data.declaration;
  await checked('cannot close shift with unconfirmed cash declarations', async () => {
    await request(`/shifts/${first.id}/reconcile`, { token: cashier, body: { actualCountedCashVnd: 1000000 }, expected: [409] });
  });
  const cashA = { billId: a.bill.id, declarationId: fresh.id, actualCashReceivedVnd: 300000, actualChangeReturnedVnd: 150000, idempotencyKey: key('cash-a') };
  await checked('8 same-key cash collections by two roles record one payment', async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, (_, index) => request('/payments/cash-confirmation', { token: index % 2 ? manager : cashier, body: cashA })));
    assert.equal(new Set(rows.map((row) => row.data.confirmation.id)).size, 1); assert.equal(await payments(a.bill), 1);
    await request('/payments/cash-confirmation', { token: cashier, body: { ...cashA, actualCashReceivedVnd: 301000, actualChangeReturnedVnd: 151000 }, expected: [409] });
  });
  await checked('settled bills cannot be cancelled, discounted or unlocked', async () => {
    await request(`/orders/${orderA.id}/status`, { token: manager, method: 'PATCH', body: { status: 'CANCELLED', cancelReason: 'Kiểm thử chặn hủy sau thu tiền' }, expected: [409] });
    await request(`/bills/${a.bill.id}/discount`, { token: manager, body: { discountVnd: 1000, discountReason: 'Kiểm thử' }, expected: [409] });
  });
  const refund = (billId, amount, name) => ({ billId, refundAmountVnd: amount, paymentChannel: 'CASH', reasonVi: `Kiểm thử hoàn tiền đồng thời ${runId}`, idempotencyKey: key(name) });
  const refundA = refund(a.bill.id, 20000, 'refund-a');
  await checked('8 same-key refunds by manager and owner record one outflow', async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, (_, index) => request('/payments/refund', { token: index % 2 ? owner : manager, body: refundA })));
    assert.equal(new Set(rows.map((row) => row.data.adjustment.id)).size, 1);
  });
  await checked('lost refund response after commit replays once', async () => {
    const opts = { token: manager, body: refund(a.bill.id, 10000, 'refund-after') };
    await lost('after', '/payments/refund', opts); assert.equal((await request('/payments/refund', opts)).data.idempotentReplay, true);
  });
  await checked('distinct simultaneous refunds cannot exceed the remaining amount', async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, (_, index) => request('/payments/refund', { token: manager, body: refund(a.bill.id, 20000, `refund-race-${index}`), expected: [200, 400, 409] })));
    assert.equal(rows.filter((row) => row.status === 200).length, 6);
    const bill = await db.bill.findUnique({ where: { id: a.bill.id } }); assert.equal(bill.refundedAmountVnd, 150000); assert.equal(bill.status, 'REFUNDED_FULL');
    await request('/customer/bill/unlock', { ...customerOptions(a.session, {}), expected: [409] });
    await request(`/orders/items/${orderA.items[0].id}/cancel`, { token: manager, body: { cancelReason: 'Kiểm thử sau hoàn tiền' }, expected: [409] });
  });
  async function prepare(table, item, quantity, name) {
    const bundle = await scan(table); await order(bundle.session, [{ menuItemId: item.id, quantity }], name); await serve(bundle.session); return bundle;
  }
  const b = await prepare(tables[1], d35, 2, 'order-b');
  const cashB = { billId: b.bill.id, actualCashReceivedVnd: 100000, actualChangeReturnedVnd: 30000 };
  await checked('same cash key cannot return the payment of another bill', async () => {
    await request('/payments/cash-confirmation', { token: cashier, body: { ...cashB, idempotencyKey: cashA.idempotencyKey }, expected: [409] });
  });
  await checked('8 distinct simultaneous cash confirmations collect a bill only once', async () => {
    const rows = await Promise.all(Array.from({ length: 8 }, (_, index) => request('/payments/cash-confirmation', { token: index % 2 ? manager : cashier, body: { ...cashB, idempotencyKey: key(`cash-b-${index}`) }, expected: [200, 409] })));
    assert.equal(rows.filter((row) => row.status === 200).length, 1); assert.equal(await payments(b.bill), 1);
  });
  await checked('lost refund request before forwarding leaves the drawer unchanged', async () => {
    const opts = { token: manager, body: refund(b.bill.id, 10000, 'refund-before') };
    await lost('before', '/payments/refund', opts); assert.equal(await db.refundAndAdjustment.count({ where: { billId: b.bill.id } }), 0);
    await request('/payments/refund', opts);
  });
  const c = await prepare(tables[2], d55, 2, 'order-c');
  await checked('lost cash request before forwarding can be retried without double collection', async () => {
    const opts = { token: cashier, body: { billId: c.bill.id, actualCashReceivedVnd: 200000, actualChangeReturnedVnd: 90000, idempotencyKey: key('cash-before') } };
    await lost('before', '/payments/cash-confirmation', opts); assert.equal(await payments(c.bill), 0);
    await request('/payments/cash-confirmation', opts); assert.equal(await payments(c.bill), 1);
  });
  const d = await prepare(tables[3], d30, 3, 'order-d');
  await checked('lost cash response after commit replays the original receipt', async () => {
    const opts = { token: cashier, body: { billId: d.bill.id, actualCashReceivedVnd: 100000, actualChangeReturnedVnd: 10000, idempotencyKey: key('cash-after') } };
    await lost('after', '/payments/cash-confirmation', opts); assert.equal(await payments(d.bill), 1);
    assert.equal((await request('/payments/cash-confirmation', opts)).data.idempotentReplay, true); assert.equal(await payments(d.bill), 1);
  });
  await checked('direct financial endpoint permissions are enforced', async () => {
    for (const token of [cashier, kitchen]) await request('/payments/refund', { token, body: refund(d.bill.id, 1000, 'forbidden'), expected: [403] });
    await request('/payments/cash-confirmation', { token: kitchen, body: cashB, expected: [403] });
    await request('/payments/refund', { body: refund(d.bill.id, 1000, 'unauthorized'), expected: [401] });
  });
  const e = await prepare(tables[4], d45, 1, 'order-e');
  await checked('unconfigured bank paths reject without recording payments', async () => {
    const configs = await db.bankAccountConfig.count({ where: { isActive: true } });
    if (configs) throw new Error('Bank configuration exists; do not simulate a real bank transfer.');
    await request('/customer/payments/vietqr', { ...customerOptions(e.session, {}), expected: [500] });
    await request('/webhooks/vietqr', { body: {}, expected: [501] });
    assert.equal(await db.bankTransferAttempt.count({ where: { billId: e.bill.id } }), 0); assert.equal(await payments(e.bill), 0);
  });
  const beforeRace = (await request('/shifts', { token: manager })).data.activeShift;
  assert.equal(beforeRace.expectedClosingCashVnd, 1260000);
  const raceRefund = refund(d.bill.id, 30000, 'refund-close-race');
  let refundResult;
  await checked('cashier close and manager refund race preserves cash and never silently approves a stale count', async () => {
    const [close, result] = await Promise.all([
      request(`/shifts/${first.id}/reconcile`, { token: cashier, body: { actualCountedCashVnd: 1260000 }, expected: [200, 422] }),
      request('/payments/refund', { token: manager, body: raceRefund, expected: [200, 409] }),
    ]); refundResult = result;
    if (close.status === 422) {
      assert.equal(result.status, 200);
      await request(`/shifts/${first.id}/reconcile`, { token: cashier, body: { actualCountedCashVnd: 1230000, cashierExplanation: 'Đã trừ khoản hoàn tiền vừa ghi nhận trước khi chốt ca.' } });
    } else assert.equal(result.status, 409);
    const closed = await db.shift.findUnique({ where: { id: first.id } }); assert.equal(closed.status, 'CLOSED_BALANCED'); assert.equal(closed.cashDiscrepancyVnd, 0);
  });
  const closedFirst = await db.shift.findUnique({ where: { id: first.id } });
  const second = (await request('/shifts/open', { token: cashier, body: { shiftNameVi: 'Ca kiểm tra giao ca', openingCashBalanceVnd: closedFirst.actualCountedCashVnd, cashierNote: `Tiếp nhận tiền két kiểm thử ${runId}` }, expected: [201] })).data.shift;
  resources.shifts.push(second.id);
  if (refundResult.status !== 200) await request('/payments/refund', { token: manager, body: raceRefund });
  await checked('unpaid table is handed over and collected in the new shift', async () => {
    await declaration(e.session, 100000, 'declare-e');
    await request('/payments/cash-confirmation', { token: cashier, body: { billId: e.bill.id, actualCashReceivedVnd: 100000.5, actualChangeReturnedVnd: 55000.5, idempotencyKey: key('fractional-cash') }, expected: [400] });
    await request('/payments/cash-confirmation', { token: cashier, body: { billId: e.bill.id, actualCashReceivedVnd: 100000, actualChangeReturnedVnd: 55000, idempotencyKey: key('cash-e') } });
    const session = await db.tableSession.findUnique({ where: { id: e.session.id } }); assert.equal(session.openedInShiftId, first.id); assert.equal(session.closedInShiftId, second.id);
    assert.equal((await db.paymentTransaction.findFirst({ where: { billId: e.bill.id } })).shiftId, second.id);
  });
  await checked('offline customer recovers an authenticated receipt without reopening a paid session', async () => {
    const response = await request(`/customer/table-session/${e.session.id}`, { customer: e.session.customerAccessToken, expected: [410] });
    assert.equal(response.error.details.receipt.bill.status, 'PAID'); assert.equal(response.error.details.receipt.bill.paidAmountVnd, 45000);
    await request(`/customer/table-session/${e.session.id}`, { customer: 'invalid', expected: [403] });
    await order(e.session, [{ menuItemId: d30.id, quantity: 1 }], 'closed-order', { expected: [409] });
  });
  await checked('staff socket disconnect reconnect reauthenticates and receives protected events', async () => {
    const socket = io(origin, { transports: ['websocket'], autoConnect: false, reconnectionDelay: 100 }); sockets.push(socket);
    socket.on('connect', () => socket.emit('auth:staff', manager));
    const authenticated = event(socket, 'auth:staff:ok'); socket.connect(); await authenticated;
    const again = event(socket, 'auth:staff:ok'); socket.io.engine.close(); await again;
    const received = event(socket, 'shift:reconciled');
    await request(`/shifts/${second.id}/reconcile`, { token: cashier, body: { actualCountedCashVnd: 1275000, cashierExplanation: 'Kiểm thử đồng thời và mất mạng: sổ thu chi khớp tiền két.' } });
    assert.equal((await received)[0].shiftId, second.id);
  });
  await checked('closed shift cannot be changed and unrelated historical shifts are intact', async () => {
    await request(`/shifts/${first.id}/cash-movements`, { token: manager, body: { movementType: 'CASH_INFLOW_OTHER', amountVnd: 1000, reasonVi: 'Kiểm thử khóa ca' }, expected: [403] });
    assert.deepEqual(await db.shift.findMany({ where: { id: { in: previousShifts.map((row) => row.id) } }, orderBy: { id: 'asc' } }), previousShifts);
  });
  await checked('PostgreSQL payments refunds ledger and drawer reconcile across both shifts', async () => {
    const bills = await db.bill.findMany({ where: { id: { in: resources.bills } } });
    assert.equal(bills.reduce((sum, bill) => sum + bill.paidAmountVnd, 0), 465000);
    assert.equal(bills.reduce((sum, bill) => sum + bill.refundedAmountVnd, 0), 190000);
    assert.equal(await db.paymentTransaction.count({ where: { billId: { in: resources.bills } } }), 5);
    const ledger = await db.financialLedgerEntry.findMany({ where: { shiftId: { in: resources.shifts }, accountBucket: 'CASH_DRAWER' } });
    assert.equal(ledger.reduce((sum, row) => sum + row.amountSignedVnd, 0), 275000);
    const last = await db.shift.findUnique({ where: { id: second.id } }); assert.equal(last.expectedClosingCashVnd, 1275000); assert.equal(last.actualCountedCashVnd, 1275000); assert.equal(last.cashDiscrepancyVnd, 0); assert.equal(last.status, 'CLOSED_BALANCED');
    assert.equal(await db.restaurantTable.count({ where: { id: { in: tables.slice(0, 5).map((table) => table.id) }, status: 'IDLE', activeSessionId: null } }), 5);
  });
  fs.writeFileSync(reportFile, JSON.stringify({ runId, completed: true, checks, resources, paidVnd: 465000, refundedVnd: 190000, netCashVnd: 275000, endingDrawerVnd: 1275000 }, null, 2));
  console.log(`Completed ${checks.length} checks; paid 465000, refunded 190000, net cash 275000, ending drawer 1275000 VND.`);
} catch (error) {
  fs.writeFileSync(reportFile, JSON.stringify({ runId, completed: false, checks, resources, error: error.message }, null, 2));
  console.error(`FAILED after ${checks.length} checks: ${error.message}. Local test records were preserved.`);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.disconnect();
  if (proxy) { proxy.closeAllConnections(); await new Promise((resolve) => proxy.close(resolve)); }
  await db.$disconnect();
}
