import test from 'node:test';
import assert from 'node:assert/strict';
import { dbStore } from '../apps/api/src/db/repository.js';
import { socketHub } from '../apps/api/src/realtime/socketHub.js';

function fixture(t) {
  const original = socketHub.io;
  const events = [];
  socketHub.io = { to: (room) => ({ emit: (name, payload) => events.push({ room, name, payload }) }) };
  t.after(() => { socketHub.io = original; });
  return events;
}

test('successful payment events wait for commit and retain their original payload', (t) => {
  const events = fixture(t), afterCommit = [];
  const payload = { bill: { paidAmountVnd: 30000 } };
  dbStore.context.run({ state: dbStore.state, afterCommit }, () => {
    socketHub.emitEvent('payment:cash_confirmed', payload, ['staff:all']);
    payload.bill.paidAmountVnd = 60000;
    assert.equal(events.length, 0);
  });
  assert.equal(afterCommit.length, 1);
  afterCommit[0]();
  assert.equal(events[0].room, 'staff:all');
  assert.equal(events[0].payload.bill.paidAmountVnd, 30000);
});

test('security violations still notify the owner when the attempted transaction is rejected', (t) => {
  const events = fixture(t), afterCommit = [];
  assert.throws(() => dbStore.context.run({ state: dbStore.state, afterCommit }, () => {
    socketHub.emitEvent('security:alert', { message: 'Thao tác không có quyền' }, ['role:OWNER']);
    throw new Error('Forbidden bank configuration change');
  }), /Forbidden/);
  assert.equal(afterCommit.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].room, 'role:OWNER');
  assert.equal(events[0].name, 'security:alert');
});
