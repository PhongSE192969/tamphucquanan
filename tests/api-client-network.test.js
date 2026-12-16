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
  assert.ok(calls.every((options) => options.signal instanceof AbortSignal && JSON.parse(options.body).idempotencyKey === 'same-request'));
});
