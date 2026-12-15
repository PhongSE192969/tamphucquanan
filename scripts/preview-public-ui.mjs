// Isolated UI fixtures: no Prisma import, database connection, or real payment.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { buildInitialSeedSnapshot } from '../apps/api/src/db/seedData.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('UI preview is available only in development.');
}

const apiOrigin = 'http://127.0.0.1:3001';
const webOrigin = 'http://127.0.0.1:5174';
const seed = buildInitialSeedSnapshot();
const bundles = new Map();
const allSessions = new Map();
let sessionNumber = 0;
const stats = { startedAt: new Date().toISOString(), events: 0, requests: {} };
const qrDataUrl = await QRCode.toDataURL('UI PREVIEW ONLY - NOT A PAYMENT CODE');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getBundle(tableCode) {
  if (bundles.has(tableCode)) return bundles.get(tableCode);
  const serial = ++sessionNumber;
  const bill = {
    id: `preview-bill-${tableCode}-${serial}`, billCode: `XEM-THU-${tableCode}-${serial}`, tableCode,
    status: 'OPEN_DRAFT', subtotalVnd: 350000, totalAmountVnd: 350000,
    discountVnd: 0, paidAmountVnd: 0, balanceDueVnd: 350000,
  };
  const bundle = {
    table: { tableCode },
    session: { id: `preview-session-${tableCode}-${serial}`, sessionCode: `PHIEN-${tableCode}-${serial}`, customerAccessToken: `preview-only-${serial}`, status: 'ACTIVE' },
    bill, orders: [], cashDeclarations: [], cashConfirmations: [], bankTransfers: [],
  };
  if (tableCode === 'PAID') {
    Object.assign(bill, { status: 'PAID', balanceDueVnd: 0, paidAmountVnd: 350000 });
    bundle.session.status = 'PAID';
    bundle.cashConfirmations.push({ actualCashReceivedVnd: 500000, actualChangeReturnedVnd: 150000, netCashCollectedVnd: 350000 });
  }
  if (['ZERO', 'VOIDED'].includes(tableCode)) {
    Object.assign(bill, { status: tableCode === 'ZERO' ? 'OPEN_DRAFT' : 'VOIDED', subtotalVnd: 0, totalAmountVnd: 0, balanceDueVnd: 0 });
  }
  if (['PENDING', 'REJECTED'].includes(tableCode)) {
    bill.status = tableCode === 'PENDING' ? 'LOCKED_FOR_PAYMENT' : 'OPEN_DRAFT';
    if (tableCode === 'PENDING') bundle.session.status = 'PAYMENT_IN_PROGRESS';
    bundle.cashDeclarations.push({ declarationCode: 'KT-TIEN-MAT', status: tableCode === 'PENDING' ? 'HANDOVER_CLAIMED' : 'REJECTED_NOT_RECEIVED', billAmountSnapshotVnd: 350000, declaredCashTenderedVnd: 500000, expectedChangeVnd: 150000 });
  }
  if (tableCode === 'EMPTY') bundle.bill = null;
  if (tableCode === 'ORDERS') {
    bundle.orders = ['SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'].map((status, index) => ({
      id: `preview-order-${index}`, batchNumber: index + 1, orderCode: `DON-XEM-THU-${index + 1}`, status,
      submittedAt: new Date().toISOString(), noteVi: 'Ít cay, không hành. Ưu tiên món cho trẻ em.',
      items: [{ id: `preview-line-${index}`, itemNameViSnapshot: seed.menuItems[3].nameVi, quantity: 2, lineTotalVnd: 500000, status, specialNoteVi: 'Không cay', cancelReason: status === 'CANCELLED' ? 'Bếp hết nguyên liệu. Vui lòng chọn món khác.' : null }],
    }));
  }
  bundles.set(tableCode, bundle);
  allSessions.set(bundle.session.id, bundle);
  return bundle;
}

function send(response, data, status = 200, code = 'PREVIEW_ERROR') {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: { message: data, code } }));
}

function sessionFor(body) {
  const bundle = [...bundles.values()].find((entry) => entry.session.id === body.tableSessionId);
  if (!bundle) throw new Error('Không tìm thấy phiên minh họa.');
  return bundle;
}

const api = http.createServer(async (request, response) => {
  const path = new URL(request.url, apiOrigin).pathname;
  stats.requests[path] = (stats.requests[path] || 0) + 1;
  try {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    if (path === '/__preview/stats') return send(response, { ...stats, activeConnections: io.engine.clientsCount });
    if (path === '/__preview/reconnect' && request.method === 'POST') {
      for (const socket of io.sockets.sockets.values()) socket.conn.close();
      return send(response, { reconnecting: true });
    }
    if (path === '/__preview/close' && request.method === 'POST') {
      getBundle(body.tableCode).session.status = 'CLOSED';
      io.emit('menu:updated', { preview: true });
      return send(response, { closed: true });
    }
    if (path === '/__preview/complete' && request.method === 'POST') {
      const bundle = getBundle(body.tableCode);
      if (bundle.bill.status === 'PAID') return send(response, { alreadyCompleted: true });
      const due = bundle.bill.balanceDueVnd;
      Object.assign(bundle.bill, { status: 'PAID', balanceDueVnd: 0, paidAmountVnd: bundle.bill.paidAmountVnd + due });
      bundle.session.status = 'CLOSED';
      const payload = { billCode: bundle.bill.billCode, tableCode: body.tableCode, billStatus: 'PAID' };
      if (body.method === 'VIETQR') {
        payload.transferStatus = 'VERIFIED';
        payload.balanceDueVnd = 0;
        io.emit('payment:vietqr_verified', payload);
      } else {
        payload.confirmation = { id: `preview-confirm-${bundle.bill.id}`, billId: bundle.bill.id, actualCashReceivedVnd: due + 150000, actualChangeReturnedVnd: 150000, netCashCollectedVnd: due };
        bundle.cashConfirmations.unshift(payload.confirmation);
        io.emit('payment:cash_confirmed', payload);
      }
      return send(response, { completed: true });
    }
    if (path === '/__preview/menu' && request.method === 'POST') {
      const item = seed.menuItems.find((entry) => entry.id === body.id);
      if (!item) return send(response, 'Không tìm thấy món minh họa.', 404);
      if (body.priceVnd !== undefined) item.priceVnd = body.priceVnd;
      if (body.availabilityStatus) item.availabilityStatus = body.availabilityStatus;
      io.emit('menu:updated', { preview: true });
      return send(response, item);
    }
    if (path === '/__preview/bill' && request.method === 'POST') {
      const bundle = getBundle(body.tableCode);
      for (const key of ['status', 'balanceDueVnd', 'paidAmountVnd', 'totalAmountVnd']) {
        if (body[key] !== undefined) bundle.bill[key] = body[key];
      }
      io.emit('menu:updated', { preview: true });
      return send(response, bundle.bill);
    }
    if (path === '/api/v1/customer/menu') {
      return send(response, { restaurant: { ...seed.restaurant, name: `XEM THỬ UI · ${seed.restaurant.name}` }, categories: seed.menuCategories, items: seed.menuItems });
    }
    if (path === '/api/v1/customer/table-session/scan' && request.method === 'POST') {
      if (body.tableCode === 'SLOW') await delay(12000);
      if (body.tableCode === 'ERROR') return send(response, 'Máy chủ minh họa đang bảo trì. Vui lòng thử lại.', 503);
      if (['CLOSED', 'CANCELLED'].includes(bundles.get(body.tableCode)?.session.status)) bundles.delete(body.tableCode);
      return send(response, getBundle(body.tableCode));
    }
    if (path.startsWith('/api/v1/customer/table-session/') && request.method === 'GET') {
      const bundle = allSessions.get(decodeURIComponent(path.split('/').at(-1)));
      if (!bundle) return send(response, 'Phiên minh họa không tồn tại.', 404, 'SESSION_NOT_FOUND');
      if (request.headers['x-customer-session-token'] !== bundle.session.customerAccessToken) return send(response, 'Token phiên minh họa không hợp lệ.', 403, 'INVALID_SESSION_TOKEN');
      if (['CLOSED', 'CANCELLED'].includes(bundle.session.status)) return send(response, 'Phiên minh họa đã đóng.', 410, 'SESSION_ALREADY_CLOSED');
      return send(response, bundle);
    }
    if (path === '/api/v1/auth/login') return send(response, 'Chế độ xem thử UI không đăng nhập vào hệ thống thật.', 503);
    if (path === '/api/v1/customer/orders') {
      await delay(4000);
      if (body.noteVi === 'UI_FAIL') return send(response, 'Đơn minh họa chưa gửi được. Giỏ hàng vẫn được giữ lại.', 503);
      const bundle = sessionFor(body);
      bundle.orders.unshift({
        id: `preview-order-${Date.now()}`, batchNumber: bundle.orders.length + 1, orderCode: 'DON-MINH-HOA', status: 'SUBMITTED', submittedAt: new Date().toISOString(), noteVi: body.noteVi,
        items: body.items.map((entry) => {
          const item = seed.menuItems.find((menuItem) => menuItem.id === entry.menuItemId);
          return { ...entry, id: entry.menuItemId, itemNameViSnapshot: item.nameVi, lineTotalVnd: item.priceVnd * entry.quantity, status: 'SUBMITTED' };
        }),
      });
      return send(response, {});
    }
    if (path === '/api/v1/customer/payments/cash-declaration') {
      const bundle = sessionFor(body);
      bundle.bill.status = 'LOCKED_FOR_PAYMENT';
      bundle.session.status = 'PAYMENT_IN_PROGRESS';
      bundle.cashDeclarations.unshift({ declarationCode: 'KHAI-BAO-MINH-HOA', status: body.customerHandoverConfirmed ? 'HANDOVER_CLAIMED' : 'DECLARED', billAmountSnapshotVnd: bundle.bill.balanceDueVnd, declaredCashTenderedVnd: body.declaredCashAmountVnd, expectedChangeVnd: body.declaredCashAmountVnd - bundle.bill.balanceDueVnd });
      return send(response, { messageVi: 'Đã gửi khai báo minh họa. Chờ nhân viên xác nhận.' });
    }
    if (path === '/api/v1/customer/bill/unlock') {
      const bundle = sessionFor(body);
      bundle.bill.status = 'OPEN_DRAFT';
      bundle.session.status = 'ACTIVE';
      bundle.cashDeclarations.forEach((entry) => { entry.status = 'SUPERSEDED'; });
      bundle.bankTransfers.forEach((entry) => { entry.status = 'SUPERSEDED'; });
      return send(response, {});
    }
    if (path === '/api/v1/customer/payments/vietqr') {
      const bundle = sessionFor(body);
      const bankTransfer = { id: `preview-qr-${bundle.session.id}`, bankShortName: 'NGÂN HÀNG MINH HỌA', accountNumber: '000000000000000000000000', accountHolderName: 'KHONG THANH TOAN - CHI XEM THU GIAO DIEN', expectedAmountVnd: bundle.bill.balanceDueVnd, paymentReference: 'NOIDUNGCHUYENKHOANRATDAIDECHECKRESPONSIVE1234567890', status: 'PENDING_VERIFICATION', qrDataUrl };
      bundle.bankTransfers = [bankTransfer];
      bundle.bill.status = 'LOCKED_FOR_PAYMENT';
      bundle.session.status = 'PAYMENT_IN_PROGRESS';
      return send(response, { bankTransfer });
    }
    if (path.startsWith('/api/v1/customer/payments/vietqr/') && path.endsWith('/claim')) {
      const id = path.split('/').at(-2);
      const transfer = [...bundles.values()].flatMap((bundle) => bundle.bankTransfers).find((entry) => entry.id === id);
      if (!transfer) return send(response, 'Không tìm thấy giao dịch minh họa.', 404);
      transfer.status = 'CUSTOMER_CLAIMED_TRANSFERRED';
      return send(response, { bankTransfer: transfer, messageVi: 'Chờ xác nhận minh họa. Không có giao dịch thật.' });
    }
    return send(response, 'Endpoint không thuộc chế độ xem thử UI.', 404);
  } catch {
    return send(response, 'Yêu cầu minh họa không hợp lệ.', 400);
  }
});

const io = new Server(api);
io.on('connection', (socket) => {
  socket.on('join:table-session', ({ tableSessionId, customerAccessToken }) => {
    const bundle = allSessions.get(tableSessionId);
    if (bundle?.session.customerAccessToken !== customerAccessToken) return;
    stats.joins = (stats.joins || 0) + 1;
    socket.join(`session:${tableSessionId}`);
  });
});
const pulse = setInterval(() => {
  stats.events += 1;
  io.emit('menu:updated', { preview: true, sequence: stats.events });
}, 30000);
let vite;
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(pulse);
  if (vite) await vite.close();
  await new Promise((resolve) => io.close(resolve));
}
process.once('SIGINT', () => { stop().then(() => process.exit(0)); });
process.once('SIGTERM', () => { stop().then(() => process.exit(0)); });
try {
  await new Promise((resolve, reject) => { api.once('error', reject); api.listen(3001, '127.0.0.1', resolve); });
  vite = await createViteServer({
    root: fileURLToPath(new URL('../apps/web', import.meta.url)),
    define: { 'import.meta.env.VITE_UI_PREVIEW': JSON.stringify('true') },
    server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy: { '/api': { target: apiOrigin }, '/socket.io': { target: apiOrigin, ws: true } } },
  });
  await vite.listen();
  console.log(`UI preview only: ${webOrigin}/login — no database, no real payments.`);
  for (const code of ['A01', 'ORDERS', 'PENDING', 'REJECTED', 'PAID', 'ZERO', 'VOIDED', 'EMPTY', 'SLOW', 'ERROR']) {
    console.log(`${code}: ${webOrigin}/m/table/${code}?k=preview`);
  }
} catch (error) {
  await stop();
  throw error;
}
