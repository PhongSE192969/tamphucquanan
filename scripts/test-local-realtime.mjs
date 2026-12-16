// Real PostgreSQL + four independent APIs. No mocked responses and no data deletion.
import fs from 'node:fs';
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
const database = new URL(config.DATABASE_URL);
assert.ok(process.argv.includes('--run'), 'Pass --run to create and retain local test transactions.');
assert.ok(config.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production');
assert.ok(['localhost', '127.0.0.1'].includes(database.hostname) && database.port === '5433' && database.pathname === '/qr_restaurant');
const db = new PrismaClient({ datasources: { db: { url: config.DATABASE_URL } } });
const resumeAt = process.argv.indexOf('--resume');
const resumeId = resumeAt >= 0 ? process.argv[resumeAt + 1] : null;
if (resumeId) assert.match(resumeId, /^[a-f0-9]{8}$/);
const portsAt = process.argv.indexOf('--ports');
const fixedPorts = portsAt >= 0 ? process.argv[portsAt + 1].split(',').map(Number) : [];
if (fixedPorts.length) assert.ok(fixedPorts.length === 4 && new Set(fixedPorts).size === 4 && fixedPorts.every((port) => Number.isInteger(port) && port > 1024 && port < 65536));
const runId = resumeId || crypto.randomUUID().slice(0, 8), key = (name) => `realtime-${runId}-${name}`;
const workers = [], origins = [], sockets = [], observers = [], checks = [], pids = [];
const resources = { shifts: [], bills: [], tables: [] };
const reportDir = path.join(process.env.LOCALAPPDATA, 'TamPhuc', 'qa'); fs.mkdirSync(reportDir, { recursive: true });
const reportFile = path.join(reportDir, `realtime-${runId}.json`);
const interactive = process.argv.includes('--interactive');
const controlFile = `${reportFile}.advance`;
let stageNumber = 0;
if (interactive) fs.writeFileSync(controlFile, '0');
async function stage(name) {
  if (!interactive) return;
  stageNumber++;
  fs.writeFileSync(reportFile, JSON.stringify({ runId, completed: false, stage: name, checks, resources, pids }, null, 2));
  console.log(`STAGE ${name}: set ${controlFile} to ${stageNumber} to continue.`);
  while (Number(fs.readFileSync(controlFile, 'utf8')) < stageNumber) await delay(200);
}
let restoreMenu, completed = false;
async function request(index, endpoint, { token, customer, body, method, expected = [200] } = {}) {
  const response = await fetch(`${origins[index]}/api/v1${endpoint}`, {
    method: method || (body ? 'POST' : 'GET'), signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(customer ? { 'x-customer-session-token': customer } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  assert.ok(expected.includes(response.status), `API ${index + 1} ${endpoint.split('?')[0]} HTTP ${response.status} ${payload.error?.code || ''}`);
  return { status: response.status, data: payload.data, error: payload.error, cacheControl: response.headers.get('cache-control') };
}
async function check(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`); }
async function waitFor(test, name) {
  for (let attempt = 0; attempt < 100; attempt++) { if (await test()) return; await delay(80); }
  throw new Error(name);
}
async function startWorker(index, port = null) {
  port ||= fixedPorts[index];
  if (!port) {
    const listener = net.createServer(); listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
    port = listener.address().port; await new Promise((resolve) => listener.close(resolve));
  }
  const child = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root, windowsHide: true, env: { ...process.env, ...config, NODE_ENV: 'development', PORT: String(port), HOST: '127.0.0.1', REALTIME_DATABASE_URL: config.DATABASE_URL },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.resume(); child.stderr.resume(); workers[index] = child; pids.push(child.pid); origins[index] = `http://127.0.0.1:${port}`;
  await waitFor(async () => {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`API ${index + 1} stopped.`);
    try { return (await request(index, '/health')).data.realtimeConnected === true; } catch { return false; }
  }, 'API did not connect its realtime listener.');
}
async function stopWorker(index) {
  const child = workers[index];
  if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
}
const auth = (token, body) => ({ token, body });
const customer = (bundle, body) => ({ customer: bundle.session.customerAccessToken, body: { tableSessionId: bundle.session.id, ...body } });
const event = (socket, name) => once(socket, name, { signal: AbortSignal.timeout(6000) });
function connect(index) {
  const socket = io(origins[index], { transports: ['websocket'], forceNew: true, autoConnect: false, reconnectionDelay: 100 });
  sockets.push(socket); return socket;
}
async function observe(index, role, credential) {
  const socket = connect(index);
  const observer = { index, role, socket, events: [], state: null, refreshes: 0, authCount: 0, loading: false, queued: false };
  observers.push(observer);
  const refresh = async () => {
    if (observer.loading) { observer.queued = true; return; }
    observer.loading = true;
    try {
      if (role === 'CUSTOMER' || role === 'OTHER_CUSTOMER') {
        const response = await request(index, `/customer/table-session/${credential.session.id}`, { customer: credential.session.customerAccessToken, expected: [200, 410] });
        assert.equal(response.cacheControl, 'no-store', 'Live customer data must not be cached, including HTTP 410 receipts.');
        observer.state = response.data || response.error.details.receipt;
      } else if (role === 'KITCHEN') observer.state = (await request(index, '/orders', { token: credential })).data;
      else observer.state = (await request(index, '/shifts', { token: credential })).data;
      observer.error = null; observer.refreshes++;
    } catch (error) { observer.error = error.message; }
    finally { observer.loading = false; if (observer.queued) { observer.queued = false; await refresh(); } }
  };
  socket.on('connect', () => {
    if (role === 'CUSTOMER' || role === 'OTHER_CUSTOMER') socket.emit('join:receipt', { tableSessionId: credential.session.id, customerAccessToken: credential.session.customerAccessToken });
    else socket.emit('auth:staff', credential);
  });
  socket.onAny((name, payload) => {
    if (name.endsWith(':error')) return;
    if (name === 'auth:staff:ok' || name === 'joined:receipt') observer.authCount++;
    observer.events.push({ name, change: payload?.change, reason: payload?.reason, eventId: payload?.eventId });
    if (name === 'sync:required' || name === 'auth:staff:ok' || name === 'joined:receipt' || /^(order:|menu:|session:|payment:|shift:|bill:)/.test(name)) void refresh();
  });
  const ready = event(socket, role === 'CUSTOMER' || role === 'OTHER_CUSTOMER' ? 'joined:receipt' : 'auth:staff:ok');
  socket.connect(); await ready;
  // Active customers also subscribe to menu and order updates; receipts remain
  // available after payment and reconnect without joining an active session room.
  if (role === 'CUSTOMER' || role === 'OTHER_CUSTOMER') {
    const joined = event(socket, 'joined:table-session');
    socket.emit('join:table-session', { tableSessionId: credential.session.id, customerAccessToken: credential.session.customerAccessToken }); await joined;
  }
  await waitFor(() => observer.state && !observer.loading, `${role} initial snapshot missing.`);
  return observer;
}
try {
  const resumedShift = resumeId ? await db.shift.findFirst({ where: { status: 'OPEN', cashierNote: `Kiểm thử Socket.IO bốn API ${resumeId}` } }) : null;
  if (resumeId) assert.ok(resumedShift, 'Only this interrupted pre-order test shift can be resumed.');
  assert.equal(await db.shift.count({ where: { status: { in: ['OPEN', 'PENDING_MANAGER_APPROVAL'] } } }), resumeId ? 1 : 0, 'An existing shift was preserved.');
  const historical = await db.shift.findMany({ where: resumedShift ? { id: { not: resumedShift.id } } : {}, orderBy: { id: 'asc' } });
  const resumedBills = resumedShift ? await db.bill.findMany({ where: { openedInShiftId: resumedShift.id } }) : [];
  if (resumeId) {
    assert.equal(resumedBills.length, 2); assert.ok(resumedBills.every((bill) => bill.totalAmountVnd === 0 && bill.paidAmountVnd === 0));
    assert.equal(await db.order.count({ where: { tableSessionId: { in: resumedBills.map((bill) => bill.tableSessionId) } } }), 0, 'Resume is only supported before ordering.');
  }
  const tables = await db.restaurantTable.findMany({ where: resumedShift ? { activeSessionId: { in: resumedBills.map((bill) => bill.tableSessionId) } } : { status: 'IDLE', activeSessionId: null, isActive: true }, orderBy: { tableCode: 'asc' }, take: 2 }); assert.equal(tables.length, 2);
  const restaurant = await db.restaurant.findFirst(); assert.equal(restaurant.taxRatePercent, 0); assert.equal(restaurant.serviceChargePercent, 0);
  const dish = await db.menuItem.findFirst({ where: { priceVnd: 30000, availabilityStatus: 'AVAILABLE', isVisible: true } }); assert.ok(dish);
  resources.tables = tables.map((row) => row.id);
  for (let i = 0; i < 4; i++) await startWorker(i);
  const login = async (index, role) => (await request(index, '/auth/login', { body: { username: secrets[`LOCAL_${role}_USERNAME`], password: secrets[`LOCAL_${role}_PASSWORD`] } })).data.token;
  const [manager, cashier, kitchen] = await Promise.all([login(3, 'MANAGER'), login(2, 'CASHIER'), login(1, 'KITCHEN')]);
  const shift = resumedShift || (await request(3, '/shifts/open', { ...auth(manager, { shiftNameVi: 'Ca kiểm tra cập nhật trực tiếp', openingCashBalanceVnd: 500000, cashierNote: `Kiểm thử Socket.IO bốn API ${runId}` }), expected: [201] })).data.shift; resources.shifts.push(shift.id);
  const scan = async (table) => {
    const bundle = (await request(0, '/customer/table-session/scan', { body: { tableCode: table.tableCode, qrSecretToken: table.qrSecretToken } })).data;
    resources.bills.push(bundle.bill.id); return bundle;
  };
  const a = await scan(tables[0]), b = await scan(tables[1]);
  const guest = await observe(0, 'CUSTOMER', a), cook = await observe(1, 'KITCHEN', kitchen), till = await observe(2, 'CASHIER', cashier), boss = await observe(3, 'MANAGER', manager), other = await observe(2, 'OTHER_CUSTOMER', b);
  const intruder = connect(1), unauthenticated = [];
  intruder.onAny((name, payload) => { if (name === 'sync:required' || /^(payment:|order:|shift:)/.test(name)) unauthenticated.push({ name, change: payload?.change }); });
  const connected = event(intruder, 'connect'); intruder.connect(); await connected;
  await check('four roles connect to four independent APIs; wrong customer token cannot join private rooms', async () => {
    const rejected = event(intruder, 'join:table-session:error'); intruder.emit('join:table-session', { tableSessionId: a.session.id, customerAccessToken: 'invalid' }); await rejected;
    const receiptRejected = event(intruder, 'join:receipt:error'); intruder.emit('join:receipt', { tableSessionId: a.session.id, customerAccessToken: 'invalid' }); await receiptRejected;
  });
  console.log(`UI_READY ${JSON.stringify({ origins, tableCode: tables[0].tableCode, pids })}`);
  await stage('before-order');
  const order = async (bundle, quantity, name) => (await request(0, '/customer/orders', { ...customer(bundle, { items: [{ menuItemId: dish.id, quantity }], noteVi: 'Kiểm tra cập nhật trực tiếp', idempotencyKey: key(name) }), expected: [200, 201] })).data.order;
  let orderA;
  await check('customer order reaches kitchen, cashier and manager through remote socket invalidations', async () => {
    const before = [cook, till, boss].map((observer) => observer.refreshes);
    orderA = await order(a, 2, 'order-a');
    await waitFor(() => cook.state.orders.some((row) => row.id === orderA.id) && [cook, till, boss].every((observer, i) => observer.refreshes > before[i]), 'Order did not reach every remote role.');
    await waitFor(() => guest.state.bill.totalAmountVnd === 60000, 'Customer bill did not update.');
  });
  await stage('order-visible');
  await check('kitchen progress reaches the customer on another API without reconnect or manual refresh', async () => {
    await request(2, `/tables/sessions/${a.session.id}/activate`, auth(cashier, {}));
    for (const status of ['PREPARING', 'READY', 'SERVED']) {
      await request(1, `/orders/${orderA.id}/status`, { ...auth(kitchen, { status }), method: 'PATCH' });
      await waitFor(() => guest.state.orders.some((row) => row.id === orderA.id && row.status === status), `Customer did not receive ${status}.`);
    }
  });
  await stage('kitchen-visible');
  await check('customer cash declaration reaches cashier and manager, then payment closes the customer receipt', async () => {
    await request(0, '/customer/payments/cash-declaration', { ...customer(a, { declaredCashAmountVnd: 100000, customerHandoverConfirmed: true, idempotencyKey: key('declare-a') }), expected: [201] });
    await request(2, '/payments/cash-confirmation', auth(cashier, { billId: a.bill.id, actualCashReceivedVnd: 100000, actualChangeReturnedVnd: 40000, idempotencyKey: key('cash-a') }));
    await waitFor(() => guest.state.bill.status === 'PAID' && boss.state.activeShift?.expectedClosingCashVnd === 560000 && till.state.activeShift?.expectedClosingCashVnd === 560000, 'Payment did not update receipt and cash drawer.');
  });
  await stage('payment-visible');
  await check('listener interruption recovers automatically and refreshes a refund missed by a connected customer', async () => {
    const rows = await db.$queryRaw`SELECT pid FROM pg_stat_activity WHERE application_name = ${`tamphuc-realtime-${workers[0].pid}`}`; assert.equal(rows.length, 1);
    const refreshes = guest.refreshes, auths = guest.authCount;
    await db.$queryRaw`SELECT pg_terminate_backend(${rows[0].pid}::int)`;
    await request(3, '/payments/refund', auth(manager, { billId: a.bill.id, refundAmountVnd: 20000, paymentChannel: 'CASH', reasonVi: 'Kiểm tra hoàn tiền khi kênh cập nhật mất kết nối', idempotencyKey: key('refund-a') }));
    await waitFor(() => guest.events.some((entry) => entry.reason === 'relay-reconnected') && guest.state.bill.refundedAmountVnd === 20000, 'Customer did not recover the missed refund.');
    assert.equal(guest.socket.connected, true); assert.equal(guest.authCount, auths); assert.ok(guest.refreshes > refreshes);
    assert.equal((await request(0, '/health')).data.realtimeConnected, true);
  });
  await stage('refund-visible');
  await check('closed receipt reconnects read-only and continues receiving refunds without reopening the table', async () => {
    const again = event(guest.socket, 'joined:receipt'); guest.socket.io.engine.close(); await again;
    await waitFor(() => !guest.loading, 'Receipt snapshot did not recover.');
    assert.equal(guest.state.session.status, 'CLOSED'); assert.equal(guest.state.bill.refundedAmountVnd, 20000);
    await request(0, '/customer/orders', { ...customer(a, { items: [{ menuItemId: dish.id, quantity: 1 }], idempotencyKey: key('closed-order') }), expected: [409] });
  });
  await check('a client joining just after payment automatically enters its read-only receipt room', async () => {
    const late = connect(1), connected = event(late, 'connect'); late.connect(); await connected;
    let activeJoin = false; late.on('joined:table-session', () => { activeJoin = true; });
    const receipt = event(late, 'joined:receipt');
    late.emit('join:table-session', { tableSessionId: a.session.id, customerAccessToken: a.session.customerAccessToken });
    assert.equal((await receipt)[0].tableSessionId, a.session.id); assert.equal(activeJoin, false);
    const response = await request(1, `/customer/table-session/${a.session.id}`, { customer: a.session.customerAccessToken, expected: [410] });
    assert.equal(response.error.details.receipt.bill.refundedAmountVnd, 20000); late.disconnect();
  });
  await check('API restart reauthenticates its kitchen socket and loads orders missed while disconnected', async () => {
    const port = new URL(origins[1]).port, auths = cook.authCount;
    await stopWorker(1);
    const orderB = await order(b, 1, 'order-b');
    await startWorker(1, Number(port));
    await waitFor(() => cook.authCount > auths && cook.state.orders.some((row) => row.id === orderB.id), 'Restarted kitchen did not recover its order.');
    await request(2, `/tables/sessions/${b.session.id}/activate`, auth(cashier, {}));
    for (const status of ['PREPARING', 'READY', 'SERVED']) await request(1, `/orders/${orderB.id}/status`, { ...auth(kitchen, { status }), method: 'PATCH' });
  });
  await check('events larger than PostgreSQL NOTIFY limit refresh remote clients without sending sensitive payloads', async () => {
    const description = 'Mô tả kiểm thử tiếng Việt. '.repeat(600);
    restoreMenu = () => request(3, `/menu/items/${dish.id}`, { ...auth(manager, { categoryId: dish.categoryId, priceVnd: dish.priceVnd, descriptionVi: dish.descriptionVi || '' }), method: 'PUT' });
    const before = cook.refreshes;
    await request(3, `/menu/items/${dish.id}`, { ...auth(manager, { categoryId: dish.categoryId, priceVnd: dish.priceVnd, descriptionVi: description }), method: 'PUT' });
    await waitFor(() => cook.refreshes > before && cook.events.some((entry) => entry.change === 'menu:updated'), 'Large event did not invalidate the remote kitchen.');
    assert.equal((await request(0, '/customer/menu')).data.items.find((row) => row.id === dish.id).descriptionVi, description.trim());
    await restoreMenu(); restoreMenu = null;
  });
  await check('rollback emits no cross-process success and retry records a payment only once', async () => {
    let unlock, ready;
    const gate = new Promise((resolve) => { unlock = resolve; }), acquired = new Promise((resolve) => { ready = resolve; });
    const lock = db.$transaction(async (client) => { await client.$queryRaw`SELECT id FROM "Bill" WHERE id = ${b.bill.id} FOR UPDATE`; ready(); await gate; }, { timeout: 20000 }); lock.catch(ready); await acquired;
    const before = boss.events.length;
    const body = { billId: b.bill.id, actualCashReceivedVnd: 30000, actualChangeReturnedVnd: 0, idempotencyKey: key('cash-b') };
    const pending = request(2, '/payments/cash-confirmation', auth(cashier, body)).then(() => true, () => false);
    try {
      await waitFor(async () => (await db.$queryRaw`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%"Bill"%' AND pid <> pg_backend_pid()`)[0].waiting > 0, 'Cash writer did not block inside transaction.');
      assert.ok(!boss.events.slice(before).some((entry) => entry.change === 'payment:cash_confirmed'));
      await stopWorker(2); assert.equal(await pending, false);
    } finally { unlock(); await lock; }
    await delay(150);
    assert.equal(await db.paymentTransaction.count({ where: { billId: b.bill.id } }), 0);
    assert.ok(!boss.events.slice(before).some((entry) => entry.change === 'payment:cash_confirmed'));
    await startWorker(2, Number(new URL(origins[2]).port));
    await request(2, '/payments/cash-confirmation', auth(cashier, body));
    await waitFor(() => boss.state.activeShift?.expectedClosingCashVnd === 570000, 'Payment retry did not reach manager.');
    assert.equal(await db.paymentTransaction.count({ where: { billId: b.bill.id } }), 1);
  });
  await check('cash drawer movements and shift closure update remote staff immediately', async () => {
    await request(3, `/shifts/${shift.id}/cash-movements`, { ...auth(manager, { movementType: 'CASH_INFLOW_OTHER', amountVnd: 1000, reasonVi: 'Kiểm tra cập nhật tiền lẻ' }), expected: [201] });
    await waitFor(() => till.state.activeShift?.expectedClosingCashVnd === 571000, 'Cash movement did not reach cashier.');
    await request(2, `/shifts/${shift.id}/reconcile`, auth(cashier, { actualCountedCashVnd: 571000, cashierExplanation: 'Kiểm thử cập nhật trực tiếp giữa bốn API, tiền khớp sổ.' }));
    await waitFor(() => !boss.state.activeShift && boss.state.shifts.find((row) => row.id === shift.id)?.status === 'CLOSED_BALANCED', 'Closed shift did not reach manager.');
  });
  await check('private table changes do not leak to another customer or an unauthenticated socket', async () => {
    assert.equal(unauthenticated.length, 0);
    // Other customer B may see its own payment, but never A's order or refund signal.
    assert.ok(!other.events.some((entry) => entry.change === 'payment:refunded'));
  });
  await check('PostgreSQL payments, refund, ledger, drawer and historical shifts remain consistent', async () => {
    const bills = await db.bill.findMany({ where: { id: { in: resources.bills } } });
    assert.equal(bills.reduce((sum, row) => sum + row.paidAmountVnd, 0), 90000);
    assert.equal(bills.reduce((sum, row) => sum + row.refundedAmountVnd, 0), 20000);
    assert.equal(await db.paymentTransaction.count({ where: { billId: { in: resources.bills } } }), 2);
    const closed = await db.shift.findUnique({ where: { id: shift.id } }); assert.equal(closed.actualCountedCashVnd, 571000); assert.equal(closed.expectedClosingCashVnd, 571000); assert.equal(closed.cashDiscrepancyVnd, 0);
    const ledger = await db.financialLedgerEntry.findMany({ where: { shiftId: shift.id, accountBucket: 'CASH_DRAWER' } }); assert.equal(ledger.reduce((sum, row) => sum + row.amountSignedVnd, 0), 71000);
    assert.equal(await db.restaurantTable.count({ where: { id: { in: resources.tables }, status: 'IDLE', activeSessionId: null } }), 2);
    assert.deepEqual(await db.shift.findMany({ where: { id: { in: historical.map((row) => row.id) } }, orderBy: { id: 'asc' } }), historical);
  });
  completed = true;
  console.log(`Completed ${checks.length} realtime checks; paid 90000, refunded 20000, other inflow 1000, ending drawer 571000 VND.`);
  await stage('complete');
} catch (error) {
  process.exitCode = 1; console.error(`FAILED after ${checks.length} checks: ${error.message}. Local records were preserved.`);
} finally {
  if (restoreMenu) await restoreMenu().catch(() => { console.error('Menu restoration needs inspection.'); });
  fs.writeFileSync(reportFile, JSON.stringify({ runId, completed, checks, resources, pids, observers: observers.map(({ role, index, refreshes, events, authCount, error }) => ({ role, index, refreshes, events, authCount, error })) }, null, 2));
  for (const socket of sockets) socket.disconnect();
  for (let i = 0; i < workers.length; i++) await stopWorker(i);
  await db.$disconnect();
}
