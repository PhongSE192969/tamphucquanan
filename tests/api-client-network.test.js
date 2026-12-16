import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest } from '../apps/web/src/api/client.js';

test('API client distinguishes lost transport/body from a server rejection and preserves retry keys', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '' } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage; });
  const body = { billId: 'test-bill', idempotencyKey: 'same-request', actualCashReceivedVnd: 50000, actualChangeReturnedVnd: 20000 };
  const calls = [];
  let mode = 'transport';
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(options);
    if (mode === 'transport') throw new TypeError('Connection reset');
    if (mode === 'body') return { ok: true, status: 200, json: async () => { throw new TypeError('Stream disconnected'); } };
    return { ok: false, status: 409, json: async () => ({ success: false, error: { code: 'BILL_ALREADY_PAID', message: 'Hóa đơn đã thu tiền.' } }) };
  });
  for (const fault of ['transport', 'body']) {
    mode = fault;
    await assert.rejects(apiRequest('/payments/cash-confirmation', { method: 'POST', body }), (error) => error.code === 'NETWORK_ERROR' && /có thể đã được ghi nhận/.test(error.message));
  }
  mode = 'business';
  await assert.rejects(apiRequest('/payments/cash-confirmation', { method: 'POST', body }), (error) => error.code === 'BILL_ALREADY_PAID' && error.status === 409);
  assert.ok(calls.every((options) => options.cache === 'no-store' && options.signal instanceof AbortSignal && JSON.parse(options.body).idempotencyKey === 'same-request'));
});

test('receipt requests bypass cached HTTP 410 responses after a refund', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '' } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage; });
  let refundedAmountVnd = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['x-customer-session-token'], 'private-test-token');
    return { ok: false, status: 410, json: async () => ({ success: false, error: {
      code: 'SESSION_ALREADY_CLOSED', details: { receipt: { bill: { refundedAmountVnd } } },
    } }) };
  });
  const options = { headers: { 'x-customer-session-token': 'private-test-token' }, cache: 'force-cache' };
  for (const amount of [0, 20000, 60000]) {
    refundedAmountVnd = amount;
    await assert.rejects(apiRequest('/customer/table-session/test-session', options), (error) => error.status === 410 && error.details.receipt.bill.refundedAmountVnd === amount);
  }
});
