import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { io as createClient } from 'socket.io-client';
import { socketHub } from '../apps/api/src/realtime/socketHub.js';
import { dbStore } from '../apps/api/src/db/repository.js';
import { SESSION_STATUS } from '@qr-restaurant/shared';
import { signStaffToken } from '../apps/api/src/middleware/auth.js';

// This suite uses isolated in-memory fixtures and never opens a database connection.
test('Customer realtime room authorization', { timeout: 15000 }, async (t) => {
  t.mock.method(dbStore, 'withReadSnapshot', async (run) => run());
  const previousSessions = dbStore.state.tableSessions;
  const previousUsers = dbStore.state.users;
  dbStore.state.users = [{ id: 'socket-staff', username: 'socket-manager', fullName: 'Quản lý', roleCode: 'MANAGER', isActive: true }];
  const activeSession = { id: 'socket-test-active', customerAccessToken: 'socket-test-valid-token', status: SESSION_STATUS.ACTIVE };
  dbStore.state.tableSessions = [
    activeSession,
    { id: 'socket-test-closed', customerAccessToken: 'socket-test-closed-token', status: SESSION_STATUS.CLOSED },
    { id: 'socket-test-cancelled', customerAccessToken: 'socket-test-cancelled-token', status: SESSION_STATUS.CANCELLED },
    { id: 'socket-test-pending', customerAccessToken: 'socket-test-pending-token', status: SESSION_STATUS.PENDING_ACTIVATION },
  ];
  const clients = new Set();
  const server = http.createServer();
  const socketServer = socketHub.init(server);
  t.after(async () => {
    for (const client of clients) client.disconnect();
    await new Promise((resolve) => socketServer.close(resolve));
    dbStore.state.tableSessions = previousSessions;
    dbStore.state.users = previousUsers;
    socketHub.io = null;
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const event = (client, name) => once(client, name, { signal: AbortSignal.timeout(2500) }).then(([payload]) => payload);

  async function connect() {
    const client = createClient(origin, { transports: ['websocket'], forceNew: true, reconnection: false, autoConnect: false });
    clients.add(client);
    const connected = event(client, 'connect');
    client.connect();
    await connected;
    return client;
  }

  async function denied(payload) {
    const client = await connect();
    let joined = false;
    client.on('joined:table-session', () => { joined = true; });
    const rejected = event(client, 'join:table-session:error');
    client.emit('join:table-session', payload);
    const error = await rejected;
    assert.match(error.message, /không hợp lệ|kết thúc/);
    assert.equal(joined, false);
    if (payload?.tableSessionId) {
      assert.equal(socketServer.sockets.adapter.rooms.get(`session:${payload.tableSessionId}`)?.has(client.id) || false, false);
    }
    return client;
  }

  await t.test('valid token receives private events; wrong token does not', async () => {
    const rejectedClient = await denied({ tableSessionId: activeSession.id, customerAccessToken: 'wrong-token' });
    const allowedClient = await connect();
    const joined = event(allowedClient, 'joined:table-session');
    allowedClient.emit('join:table-session', { tableSessionId: activeSession.id, customerAccessToken: activeSession.customerAccessToken });
    assert.equal((await joined).tableSessionId, activeSession.id);
    let leaked = false;
    rejectedClient.on('test:private-payment', () => { leaked = true; });
    const received = event(allowedClient, 'test:private-payment');
    socketHub.emitEvent('test:private-payment', { marker: 'private-fixture' }, [`session:${activeSession.id}`]);
    assert.equal((await received).marker, 'private-fixture');
    assert.equal(leaked, false);
  });

  await t.test('missing, null, malformed and unknown-session payloads are rejected', async () => {
    for (const payload of [undefined, null, {}, 'invalid', { tableSessionId: activeSession.id }, { tableSessionId: 'unknown', customerAccessToken: activeSession.customerAccessToken }]) {
      await denied(payload);
    }
  });

  await t.test('closed and cancelled sessions cannot join with their old token', async () => {
    await denied({ tableSessionId: 'socket-test-closed', customerAccessToken: 'socket-test-closed-token' });
    await denied({ tableSessionId: 'socket-test-cancelled', customerAccessToken: 'socket-test-cancelled-token' });
  });

  await t.test('a pending session can receive staff activation', async () => {
    const client = await connect();
    const joined = event(client, 'joined:table-session');
    client.emit('join:table-session', { tableSessionId: 'socket-test-pending', customerAccessToken: 'socket-test-pending-token' });
    await joined;
    const received = event(client, 'session:activated');
    socketHub.emitEvent('session:activated', { activated: true }, ['session:socket-test-pending']);
    assert.equal((await received).activated, true);
  });

  await t.test('an already authorized customer receives the terminal payment event', async () => {
    const client = await connect();
    const joined = event(client, 'joined:table-session');
    client.emit('join:table-session', { tableSessionId: activeSession.id, customerAccessToken: activeSession.customerAccessToken });
    await joined;
    activeSession.status = SESSION_STATUS.CLOSED;
    const received = event(client, 'payment:cash_confirmed');
    socketHub.emitEvent('payment:cash_confirmed', { billStatus: 'PAID' }, [`session:${activeSession.id}`]);
    assert.equal((await received).billStatus, 'PAID');
    await denied({ tableSessionId: activeSession.id, customerAccessToken: activeSession.customerAccessToken });
  });

  await t.test('joining after payment grants only the authenticated receipt room', async () => {
    const client = await connect(), joined = event(client, 'joined:receipt');
    client.emit('join:table-session', { tableSessionId: activeSession.id, customerAccessToken: activeSession.customerAccessToken });
    assert.equal((await joined).tableSessionId, activeSession.id);
    assert.equal(socketServer.sockets.adapter.rooms.get(`session:${activeSession.id}`)?.has(client.id) || false, false);
    assert.equal(socketServer.sockets.adapter.rooms.get(`receipt:${activeSession.id}`)?.has(client.id), true);
    const received = event(client, 'payment:refunded');
    socketHub.emitEvent('payment:refunded', { refundedAmountVnd: 1000 }, [`receipt:${activeSession.id}`]);
    assert.equal((await received).refundedAmountVnd, 1000);
    const rejected = event(client, 'join:receipt:error');
    client.emit('join:receipt', { tableSessionId: activeSession.id, customerAccessToken: 'wrong' }); await rejected;
  });

  await t.test('staff rooms use the live role and are revoked when reauthentication fails', async () => {
    const client = await connect(), user = dbStore.state.users[0];
    const token = signStaffToken({ ...user, roleCode: 'OWNER' });
    const authenticated = event(client, 'auth:staff:ok'); client.emit('auth:staff', token);
    assert.equal((await authenticated).roleCode, 'MANAGER');
    assert.equal(socketServer.sockets.adapter.rooms.get('role:OWNER')?.has(client.id) || false, false);
    user.isActive = false;
    const rejected = event(client, 'auth:staff:error'); client.emit('auth:staff', token); await rejected;
    assert.equal(socketServer.sockets.adapter.rooms.get('staff:all')?.has(client.id) || false, false);
    assert.equal(socketServer.sockets.adapter.rooms.get('role:MANAGER')?.has(client.id) || false, false);
  });

  await t.test('an earlier authentication cannot rejoin staff rooms after a newer attempt fails', async (t) => {
    const client = await connect(), user = dbStore.state.users[0]; user.isActive = true;
    let release, ready, finished;
    const gate = new Promise((resolve) => { release = resolve; });
    const pending = new Promise((resolve) => { ready = resolve; });
    const done = new Promise((resolve) => { finished = resolve; });
    t.mock.method(dbStore, 'withReadSnapshot', async (run) => { ready(); await gate; run(); finished(); });
    client.emit('auth:staff', signStaffToken(user)); await pending;
    const rejected = event(client, 'auth:staff:error'); client.emit('auth:staff', 'invalid'); await rejected;
    release(); await done;
    assert.equal(socketServer.sockets.adapter.rooms.get('staff:all')?.has(client.id) || false, false);
    assert.equal(socketServer.sockets.adapter.rooms.get('role:MANAGER')?.has(client.id) || false, false);
  });
});
