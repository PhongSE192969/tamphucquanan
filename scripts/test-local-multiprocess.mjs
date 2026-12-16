// Opt-in, additive tests against three independent API processes and the existing local PostgreSQL.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';

const root = path.resolve(import.meta.dirname, '..');
const config = dotenv.parse(fs.readFileSync(path.join(root, '.env')));
const secrets = dotenv.parse(fs.readFileSync(path.join(root, '.env.local')));
const url = new URL(config.DATABASE_URL);
assert.ok(process.argv.includes('--run'), 'Pass --run to create and retain local test transactions.');
assert.ok(config.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5433' && url.pathname === '/qr_restaurant');
const db = new PrismaClient({ datasources: { db: { url: config.DATABASE_URL } } });
const runId = crypto.randomUUID().slice(0, 8);
const key = (name) => `multiprocess-${runId}-${name}`;
const workers = [], origins = [], checks = [], resources = { shifts: [], bills: [], tables: [] };
const processHistory = [], sockets = [];
const reportDir = path.join(os.homedir(), 'AppData', 'Local', 'TamPhuc', 'qa');
fs.mkdirSync(reportDir, { recursive: true });
const reportFile = path.join(reportDir, `multiprocess-${runId}.json`);
let completed = false;
let manager, cashier;
let opening = 1000000;

async function request(index, endpoint, { token, customer, body, method, expected = [200] } = {}) {
  const response = await fetch(`${origins[index]}/api/v1${endpoint}`, {
    method: method || (body ? 'POST' : 'GET'), signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(customer ? { 'x-customer-session-token': customer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  assert.ok(expected.includes(response.status), `API ${index + 1} ${endpoint.split('?')[0]} HTTP ${response.status} ${payload.error?.code || ''}`);
  return { status: response.status, data: payload.data, error: payload.error };
}
async function check(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`); }
async function startWorker(index = origins.length) {
  const listener = net.createServer(); listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
  const port = listener.address().port; await new Promise((resolve) => listener.close(resolve));
  const child = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root, windowsHide: true, env: { ...process.env, ...config, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Consume output without logging URLs, credentials, or request tokens.
  child.stdout.resume(); child.stderr.resume(); workers[index] = child; origins[index] = `http://127.0.0.1:${port}`;
  processHistory.push(child.pid);
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`API ${index + 1} stopped during startup.`);
    try { assert.equal((await request(index, '/health')).data.supabaseConnected, true); return; }
    catch (error) { if (attempt === 59) throw error; await delay(250); }
  }
}
const auth = (token, body) => ({ token, body });
const customer = (bundle, body) => ({ customer: bundle.session.customerAccessToken, body: { tableSessionId: bundle.session.id, ...body } });
async function openShift(name) {
  const shift = (await request(0, '/shifts/open', { ...auth(cashier, { shiftNameVi: name, openingCashBalanceVnd: opening, cashierNote: `Kiểm thử nhiều API ${runId}` }), expected: [201] })).data.shift;
  resources.shifts.push(shift.id); return shift;
}
async function assertAllRead(shiftId, expectedCash) {
  const views = await Promise.all(origins.map((_, i) => request(i, '/shifts', { token: manager })));
  for (const view of views) {
    const shift = view.data.shifts.find((row) => row.id === shiftId);
    assert.ok(shift, 'Another process has stale shift data.');
    assert.equal(shift.expectedClosingCashVnd, expectedCash);
  }
}
async function waitFor(test, message) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await test()) return;
    await delay(50);
  }
  throw new Error(message);
}
async function blockedRace(actions) {
  let unlock, ready;
  const gate = new Promise((resolve) => { unlock = resolve; });
  const acquired = new Promise((resolve) => { ready = resolve; });
  const lock = db.$transaction(async (client) => {
    await client.$executeRaw`SELECT pg_advisory_xact_lock(1413565776, 1)`;
    ready(); await gate;
  }, { timeout: 20000 });
  // Always observe errors from the lock holder, including before its ready signal.
  lock.catch(ready);
  await acquired;
  const results = Promise.all(actions());
  results.catch(() => {});
  try {
    await waitFor(async () => {
      const rows = await db.$queryRaw`SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND classid = 1413565776 AND objid = 1 AND NOT granted`;
      return rows[0].waiting >= 3;
    }, 'Three API processes did not reach the PostgreSQL lock.');
  } finally { unlock(); await lock; }
  return results;
}
try {
  assert.equal(await db.shift.count({ where: { status: { in: ['OPEN', 'PENDING_MANAGER_APPROVAL'] } } }), 0, 'An existing shift was preserved.');
  const historical = await db.shift.findMany({ orderBy: { id: 'asc' } });
  const tables = await db.restaurantTable.findMany({ where: { status: 'IDLE', activeSessionId: null, isActive: true }, orderBy: { tableCode: 'asc' }, take: 5 });
  assert.equal(tables.length, 5, 'Five idle tables are required; existing sessions were preserved.');
  const restaurant = await db.restaurant.findFirst();
  assert.equal(restaurant.taxRatePercent, 0); assert.equal(restaurant.serviceChargePercent, 0);
  const dish = await db.menuItem.findFirst({ where: { priceVnd: 30000, availabilityStatus: 'AVAILABLE', isVisible: true } }); assert.ok(dish);
  resources.tables = tables.map((row) => row.id);
  for (let index = 0; index < 3; index++) await startWorker();
  manager = (await request(0, '/auth/login', { body: { username: secrets.LOCAL_MANAGER_USERNAME, password: secrets.LOCAL_MANAGER_PASSWORD } })).data.token;
  cashier = (await request(1, '/auth/login', { body: { username: secrets.LOCAL_CASHIER_USERNAME, password: secrets.LOCAL_CASHIER_PASSWORD } })).data.token;
  console.log(`Started three independent API processes: ${workers.map((child) => child.pid).join(', ')}.`);
  if (process.argv.includes('--probe')) {
    const first = await openShift('Ca kiểm tra nhiều máy chủ');
    try { await check('all processes read a shift opened by another process', () => assertAllRead(first.id, opening)); }
    finally { await request(0, `/shifts/${first.id}/reconcile`, auth(cashier, { actualCountedCashVnd: opening, cashierExplanation: 'Kiểm tra dữ liệu giữa các máy chủ, chưa thu chi.' })); }
    completed = true;
  } else {
    const opens = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, '/shifts/open', {
      ...auth(cashier, { shiftNameVi: 'Ca kiểm tra nhiều máy chủ', openingCashBalanceVnd: opening, cashierNote: `Kiểm thử nhiều API ${runId}` }), expected: [201, 409],
    })));
    assert.equal(opens.filter((row) => row.status === 201).length, 1);
    const first = opens.find((row) => row.status === 201).data.shift; resources.shifts.push(first.id);
    checks.push('9 opens across 3 API processes create exactly one active shift');
    await check('all three processes read a newly opened shift', () => assertAllRead(first.id, opening));
    async function prepare(table, quantity, name, concurrent = false) {
      const scans = await Promise.all(Array.from({ length: concurrent ? 9 : 1 }, (_, i) => request(i % 3, '/customer/table-session/scan', { body: { tableCode: table.tableCode, qrSecretToken: table.qrSecretToken } })));
      assert.equal(new Set(scans.map((row) => row.data.session.id)).size, 1);
      const bundle = scans[0].data; resources.bills.push(bundle.bill.id);
      const orders = await Promise.all(Array.from({ length: concurrent ? 9 : 1 }, (_, i) => request(i % 3, '/customer/orders', {
        ...customer(bundle, { items: [{ menuItemId: dish.id, quantity }], noteVi: `Kiểm thử nhiều API ${runId}`, idempotencyKey: key(name) }), expected: [200, 201],
      })));
      assert.equal(new Set(orders.map((row) => row.data.order.id)).size, 1);
      await request(2, `/tables/sessions/${bundle.session.id}/activate`, auth(cashier, {}));
      return bundle;
    }
    let a;
    await check('9 scans and same-key orders across processes create one session and order', async () => { a = await prepare(tables[0], 4, 'order-a', true); });
    const cash = (bundle, name) => ({ billId: bundle.bill.id, actualCashReceivedVnd: bundle.bill.balanceDueVnd, actualChangeReturnedVnd: 0, idempotencyKey: key(name) });
    // Initial scan bill is empty; retrieve the priced bill from PostgreSQL for exact cash input.
    const price = async (bundle) => { bundle.bill = await db.bill.findUnique({ where: { id: bundle.bill.id } }); return bundle; };
    await price(a);
    const cashA = cash(a, 'cash-a');
    await check('9 same-key cash confirmations across processes create one payment', async () => {
      const rows = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, '/payments/cash-confirmation', auth(i % 2 ? cashier : manager, cashA))));
      assert.equal(new Set(rows.map((row) => row.data.confirmation.id)).size, 1);
      assert.equal(await db.paymentTransaction.count({ where: { billId: a.bill.id } }), 1);
      await assertAllRead(first.id, 1120000);
    });
    const refund = (bundle, amount, name) => ({ billId: bundle.bill.id, refundAmountVnd: amount, paymentChannel: 'CASH', reasonVi: `Kiểm thử hoàn tiền nhiều API ${runId}`, idempotencyKey: key(name) });
    const refundA = refund(a, 10000, 'refund-a');
    await check('9 same-key refunds across processes create one outflow', async () => {
      const rows = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, '/payments/refund', auth(manager, refundA))));
      assert.equal(new Set(rows.map((row) => row.data.adjustment.id)).size, 1);
      assert.equal(await db.refundAndAdjustment.count({ where: { billId: a.bill.id } }), 1);
      await assertAllRead(first.id, 1110000);
    });
    await check('distinct concurrent refunds cannot exceed the refundable balance', async () => {
      const rows = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, '/payments/refund', { ...auth(manager, refund(a, 20000, `refund-bound-${i}`)), expected: [200, 400, 409] })));
      assert.equal(rows.filter((row) => row.status === 200).length, 5);
      assert.equal((await db.bill.findUnique({ where: { id: a.bill.id } })).refundedAmountVnd, 110000);
      await request(2, '/payments/refund', auth(manager, refund(a, 10000, 'refund-final')));
      await assertAllRead(first.id, 1000000);
    });
    const b = await price(await prepare(tables[1], 3, 'order-b'));
    await check('9 different cash keys collect the same bill only once across processes', async () => {
      const rows = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, '/payments/cash-confirmation', { ...auth(cashier, cash(b, `cash-b-${i}`)), expected: [200, 409] })));
      assert.equal(rows.filter((row) => row.status === 200).length, 1);
      assert.equal(await db.paymentTransaction.count({ where: { billId: b.bill.id } }), 1);
      await assertAllRead(first.id, 1090000);
    });
    const d = await price(await prepare(tables[3], 5, 'order-d'));
    await check('killing an API after partial SQL writes rolls back cash, bill and table, without a success event', async () => {
      const socket = io(origins[2], { transports: ['websocket'], autoConnect: false, reconnection: false }); sockets.push(socket);
      socket.on('connect', () => socket.emit('auth:staff', manager));
      const authenticated = once(socket, 'auth:staff:ok', { signal: AbortSignal.timeout(5000) }); socket.connect(); await authenticated;
      let successEvents = 0;
      socket.on('payment:cash_confirmed', () => { successEvents++; });
      let unlock, ready;
      const gate = new Promise((resolve) => { unlock = resolve; });
      const acquired = new Promise((resolve) => { ready = resolve; });
      const lock = db.$transaction(async (client) => {
        await client.$queryRaw`SELECT id FROM "Bill" WHERE id = ${d.bill.id} FOR UPDATE`;
        ready(); await gate;
      }, { timeout: 20000 }); lock.catch(ready); await acquired;
      const before = await db.shift.findUnique({ where: { id: first.id } });
      const attempt = request(2, '/payments/cash-confirmation', auth(cashier, cash(d, 'cash-d'))).then(() => ({ received: true }), () => ({ received: false }));
      try {
        await waitFor(async () => {
          const rows = await db.$queryRaw`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"Bill"%' AND pid <> pg_backend_pid()`;
          return rows[0].waiting > 0;
        }, 'Cash writer did not reach the locked bill after writing the shift.');
        // The writer updates Shift and RestaurantTable before reaching the Bill row.
        // Other connections must still see the committed values while SQL is blocked.
        assert.deepEqual(await db.shift.findUnique({ where: { id: first.id } }), before);
        assert.equal(await db.paymentTransaction.count({ where: { billId: d.bill.id } }), 0);
        await assertAllRead(first.id, 1090000);
        assert.equal(successEvents, 0);
        const exited = once(workers[2], 'exit'); workers[2].kill(); await exited;
        assert.equal((await attempt).received, false);
      } finally { unlock(); await lock; socket.disconnect(); }
      await waitFor(async () => (await db.$queryRaw`SELECT count(*)::int AS held FROM pg_locks WHERE locktype = 'advisory' AND classid = 1413565776 AND objid = 1 AND granted`)[0].held === 0, 'A terminated API left its lock behind.');
      assert.deepEqual(await db.shift.findUnique({ where: { id: first.id } }), before);
      assert.equal((await db.bill.findUnique({ where: { id: d.bill.id } })).paidAmountVnd, 0);
      assert.equal((await db.restaurantTable.findUnique({ where: { id: tables[3].id } })).activeSessionId, d.session.id);
      await startWorker(2);
      await request(2, '/payments/cash-confirmation', auth(cashier, cash(d, 'cash-d')));
      assert.equal(await db.paymentTransaction.count({ where: { billId: d.bill.id } }), 1);
      await assertAllRead(first.id, 1240000);
    });
    const c = await price(await prepare(tables[2], 2, 'order-c'));
    const e = await price(await prepare(tables[4], 1, 'order-e'));
    let cashRace, refundRace;
    await check('cash collection, refund and close on three APIs cannot silently accept a stale drawer count', async () => {
      const [collected, refunded, closed] = await blockedRace(() => [
        request(0, '/payments/cash-confirmation', { ...auth(cashier, cash(c, 'cash-c')), expected: [200, 409] }),
        request(1, '/payments/refund', { ...auth(manager, refund(b, 10000, 'refund-b')), expected: [200, 409] }),
        request(2, `/shifts/${first.id}/reconcile`, { ...auth(cashier, { actualCountedCashVnd: 1240000 }), expected: [200, 422] }),
      ]);
      cashRace = collected; refundRace = refunded;
      if (closed.status === 200) {
        assert.equal(collected.status, 409); assert.equal(refunded.status, 409);
      } else {
        assert.equal(collected.status, 200); assert.equal(refunded.status, 200);
        await request(1, `/shifts/${first.id}/reconcile`, auth(cashier, { actualCountedCashVnd: 1290000 }));
      }
      const shift = await db.shift.findUnique({ where: { id: first.id } });
      assert.equal(shift.status, 'CLOSED_BALANCED'); assert.equal(shift.cashDiscrepancyVnd, 0);
      assert.equal(await db.shiftReconciliation.count({ where: { shiftId: first.id } }), 1);
    });
    const closedFirst = await db.shift.findUnique({ where: { id: first.id } }); opening = closedFirst.actualCountedCashVnd;
    const second = await openShift('Ca kiểm tra giao ca nhiều máy chủ');
    if (cashRace.status !== 200) await request(1, '/payments/cash-confirmation', auth(cashier, cash(c, 'cash-c')));
    if (refundRace.status !== 200) await request(2, '/payments/refund', auth(manager, refund(b, 10000, 'refund-b')));
    await request(0, '/payments/cash-confirmation', auth(cashier, cash(e, 'cash-e')));
    await check('handover records money in the receiving shift without modifying the locked shift', async () => {
      assert.deepEqual(await db.shift.findUnique({ where: { id: first.id } }), closedFirst);
      assert.equal((await db.paymentTransaction.findFirst({ where: { billId: e.bill.id } })).shiftId, second.id);
      await assertAllRead(second.id, 1320000);
    });
    await check('refund committed on API 1 makes stale close attempts on all APIs fail', async () => {
      await request(0, '/payments/refund', auth(manager, refund(d, 10000, 'refund-d')));
      const rows = await Promise.all(origins.map((_, i) => request(i, `/shifts/${second.id}/reconcile`, { ...auth(cashier, { actualCountedCashVnd: 1320000 }), expected: [422] })));
      assert.ok(rows.every((row) => row.error.code === 'SHIFT_DISCREPANCY_EXPLANATION_REQUIRED'));
      assert.equal(await db.shiftReconciliation.count({ where: { shiftId: second.id } }), 0);
      await assertAllRead(second.id, 1310000);
    });
    await check('9 simultaneous valid close requests create exactly one locked reconciliation', async () => {
      const rows = await blockedRace(() => Array.from({ length: 9 }, (_, i) => request(i % 3, `/shifts/${second.id}/reconcile`, { ...auth(cashier, { actualCountedCashVnd: 1310000, cashierExplanation: 'Ba máy chủ kiểm tra thu hoàn và chốt ca, tiền khớp sổ.' }), expected: [200, 403] })));
      assert.equal(rows.filter((row) => row.status === 200).length, 1);
      assert.equal(await db.shiftReconciliation.count({ where: { shiftId: second.id } }), 1);
    });
    await check('late new financial requests fail, but committed retries replay safely after closing', async () => {
      await request(0, '/payments/refund', { ...auth(manager, refund(d, 1000, 'too-late')), expected: [409] });
      await request(1, '/payments/cash-confirmation', { ...auth(cashier, cash(c, 'too-late')), expected: [409] });
      assert.equal((await request(2, '/payments/cash-confirmation', auth(cashier, cashA))).data.idempotentReplay, true);
      assert.equal((await request(1, '/payments/refund', auth(manager, refundA))).data.idempotentReplay, true);
    });
    await check('PostgreSQL cash ledger, movements, bills and both reconciliations agree', async () => {
      const bills = await db.bill.findMany({ where: { id: { in: resources.bills } } });
      assert.equal(bills.reduce((sum, row) => sum + row.paidAmountVnd, 0), 450000);
      assert.equal(bills.reduce((sum, row) => sum + row.refundedAmountVnd, 0), 140000);
      assert.equal(await db.paymentTransaction.count({ where: { billId: { in: resources.bills } } }), 5);
      const ledger = await db.financialLedgerEntry.findMany({ where: { shiftId: { in: resources.shifts }, accountBucket: 'CASH_DRAWER' } });
      assert.equal(ledger.reduce((sum, row) => sum + row.amountSignedVnd, 0), 310000);
      for (const shiftId of resources.shifts) {
        const shift = await db.shift.findUnique({ where: { id: shiftId } });
        const movements = await db.cashDrawerMovement.findMany({ where: { shiftId } });
        assert.equal(movements.reduce((sum, row) => sum + row.amountSignedVnd, 0), shift.expectedClosingCashVnd);
        assert.equal(shift.status, 'CLOSED_BALANCED'); assert.equal(shift.cashDiscrepancyVnd, 0);
      }
      const last = await db.shift.findUnique({ where: { id: second.id } }); assert.equal(last.actualCountedCashVnd, 1310000);
      assert.deepEqual(await db.shift.findMany({ where: { id: { in: historical.map((row) => row.id) } }, orderBy: { id: 'asc' } }), historical);
      assert.equal(await db.restaurantTable.count({ where: { id: { in: resources.tables }, status: 'IDLE', activeSessionId: null } }), 5);
    });
    completed = true;
    console.log(`Completed ${checks.length} checks across three APIs; paid 450000, refunded 140000, ending drawer 1310000 VND.`);
  }
} catch (error) {
  process.exitCode = 1; console.error(`FAILED after ${checks.length} checks: ${error.message}. Local records were preserved.`);
  fs.writeFileSync(reportFile, JSON.stringify({ runId, completed: false, checks, resources, error: error.message, pids: processHistory }, null, 2));
} finally {
  if (!process.exitCode) fs.writeFileSync(reportFile, JSON.stringify({ runId, completed, checks, resources, pids: processHistory }, null, 2));
  for (const socket of sockets) socket.disconnect();
  for (const child of workers) {
    if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
  }
  await db.$disconnect();
}
