import test from 'node:test';
import assert from 'node:assert/strict';
import { dbStore } from '../apps/api/src/db/repository.js';

// Isolated repository instances, mocked SQL transport; no Prisma initialization.
function fixture(t, { commitError = false, lockError = false, notifyError = false } = {}) {
  const store = new dbStore.constructor();
  const committed = structuredClone(store.state);
  committed.bills = [{ id: 'bill', paidAmountVnd: 0 }];
  store.state = structuredClone(committed);
  const trace = [], options = [];
  const client = {
    $executeRaw: async (strings) => {
      if (strings.join('').includes('pg_notify')) {
        trace.push('notify-sql');
        if (notifyError) throw new Error('notification commit failed');
        return;
      }
      trace.push('lock'); assert.match(strings.join(''), /pg_advisory_xact_lock/);
      if (lockError) throw new Error('lock timeout');
    },
    bill: { upsert: async ({ create }) => { trace.push('write'); assert.equal(create.id, 'bill'); } },
  };
  store.prismaClient = {
    $transaction: async (run, settings) => {
      options.push(settings);
      const result = await run(client);
      if (commitError) throw new Error('commit failed');
      trace.push('commit'); return result;
    },
  };
  store.supabaseConnected = true;
  t.mock.method(store, 'ensureConnected', async () => {});
  t.mock.method(store, 'loadStateFromSupabase', async (connection, settings) => {
    assert.equal(connection, client); assert.equal(settings.publish, false);
    trace.push('load'); return structuredClone(committed);
  });
  return { store, committed, trace, options, client };
}

test('writer locks then loads fresh state, persists on the same connection and notifies only after commit', async (t) => {
  const { store, trace, options } = fixture(t);
  store.state.bills[0].paidAmountVnd = 999; // stale process cache must not be used
  const result = await store.withTransaction(async (state) => {
    trace.push('business'); assert.equal(state.bills[0].paidAmountVnd, 0);
    assert.equal(store.state, state);
    state.bills[0].paidAmountVnd = 30000;
    store.afterCommit(() => trace.push('notify'));
    assert.ok(!trace.includes('notify'));
    return state.bills[0];
  });
  assert.deepEqual(trace, ['lock', 'load', 'business', 'write', 'commit', 'notify']);
  assert.equal(options[0].isolationLevel, 'ReadCommitted');
  assert.equal(result.paidAmountVnd, 30000);
  assert.equal(store.state.bills[0].paidAmountVnd, 30000);
});

test('cross-process invalidations use the payment transaction before commit', async (t) => {
  const { store, trace } = fixture(t);
  assert.equal(store.queueNotification('test', '{}'), false);
  await store.withTransaction(async (state) => {
    state.bills[0].paidAmountVnd = 30000;
    assert.equal(store.queueNotification('test', '{"change":"payment:cash_confirmed"}'), true);
    store.afterCommit(() => trace.push('local-notify'));
  });
  assert.deepEqual(trace, ['lock', 'load', 'write', 'notify-sql', 'commit', 'local-notify']);
});

test('a notification SQL failure rolls back the payment and emits no local success', async (t) => {
  const { store, trace } = fixture(t, { notifyError: true });
  await assert.rejects(store.withTransaction(async (state) => {
    state.bills[0].paidAmountVnd = 30000;
    store.queueNotification('test', '{}');
    store.afterCommit(() => assert.fail('Rolled back payment was announced'));
  }), /notification commit failed/);
  assert.equal(store.state.bills[0].paidAmountVnd, 0);
  assert.deepEqual(trace, ['lock', 'load', 'write', 'notify-sql']);
});

test('business failure discards working state and notifications and releases the local mutex', async (t) => {
  const { store, trace } = fixture(t);
  await assert.rejects(store.withTransaction(async (state) => {
    state.bills[0].paidAmountVnd = 30000;
    store.afterCommit(() => assert.fail('Rolled back transaction emitted a success event'));
    throw new Error('invalid payment');
  }), /invalid payment/);
  assert.deepEqual(trace, ['lock', 'load']);
  assert.equal(store.state.bills[0].paidAmountVnd, 0);
  await store.withTransaction(async () => {});
  assert.equal(trace.at(-1), 'commit');
});

test('database commit failure never publishes the working state or success notifications', async (t) => {
  const { store, trace } = fixture(t, { commitError: true });
  await assert.rejects(store.withTransaction(async (state) => {
    state.bills[0].paidAmountVnd = 30000;
    store.afterCommit(() => assert.fail('Failed commit emitted a success event'));
  }), /commit failed/);
  assert.equal(store.state.bills[0].paidAmountVnd, 0);
  assert.deepEqual(trace, ['lock', 'load', 'write']);
});

test('failure to acquire the database lock cannot execute business logic', async (t) => {
  const { store, trace } = fixture(t, { lockError: true });
  await assert.rejects(store.withTransaction(async () => assert.fail('Lock was not acquired')), /lock timeout/);
  assert.deepEqual(trace, ['lock']);
});

test('read snapshots remain isolated from a pending write and preserve one consistent request view', async (t) => {
  const { store, options } = fixture(t);
  let ready, continueWrite;
  const writing = new Promise((resolve) => { ready = resolve; });
  const gate = new Promise((resolve) => { continueWrite = resolve; });
  const pending = store.withTransaction(async (state) => {
    state.bills[0].paidAmountVnd = 30000; ready(); await gate;
    assert.equal(store.state.bills[0].paidAmountVnd, 30000);
  });
  await writing;
  try {
    assert.equal(store.state.bills[0].paidAmountVnd, 0);
    await store.withReadSnapshot(async () => {
      assert.equal(store.state.bills[0].paidAmountVnd, 0);
      continueWrite(); await pending;
      assert.equal(store.state.bills[0].paidAmountVnd, 0);
    });
    assert.equal(options[1].isolationLevel, 'RepeatableRead');
    assert.equal(store.state.bills[0].paidAmountVnd, 30000);
  } finally { continueWrite(); await pending; }
});
