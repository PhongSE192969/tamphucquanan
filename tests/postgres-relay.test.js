import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { PostgresRelay, REALTIME_CHANNEL, encodeInvalidation } from '../apps/api/src/realtime/postgresRelay.js';

function fixture() {
  const clients = [], packets = [], timeline = [];
  class Client extends EventEmitter {
    async connect() { timeline.push('connect'); }
    async query(sql, values) { timeline.push(sql.startsWith('LISTEN') ? 'listen' : 'publish'); this.values = values; }
    async end() { this.ended = true; }
  }
  const relay = new PostgresRelay({
    connectionString: 'unused-unit-test-url', sourceId: 'self',
    createClient: () => { const client = new Client(); clients.push(client); return client; },
    onInvalidation: (packet) => packets.push(packet), onReconnect: () => timeline.push('resync'),
  });
  return { relay, clients, packets, timeline };
}

test('relay accepts scoped remote invalidations and ignores echoes, invalid packets and arbitrary rooms', async () => {
  const { relay, clients, packets } = fixture();
  await relay.start(); assert.equal(relay.connected, true);
  const client = clients[0];
  const send = (payload, channel = REALTIME_CHANNEL) => client.emit('notification', { channel, payload });
  send(encodeInvalidation('self', 'order:new', ['staff:all']));
  send('invalid json'); send('null');
  send(encodeInvalidation('other', 'order:new', ['unprotected-room']));
  send(encodeInvalidation('other', 'order:new', ['staff:all']), 'wrong-channel');
  send(encodeInvalidation('other', 'order:new', ['staff:all', 'receipt:session-1', 'staff:all']));
  assert.equal(packets.length, 1);
  assert.deepEqual(packets[0].rooms, ['staff:all', 'receipt:session-1']);
  assert.deepEqual(Object.keys(packets[0]).sort(), ['change', 'eventId', 'rooms', 'sourceId', 'version']);
  assert.ok(Buffer.byteLength(JSON.stringify(packets[0])) < 1000);
  await relay.close(); send(encodeInvalidation('other', 'payment:refunded', ['staff:all']));
  assert.equal(packets.length, 1);
});

test('reconnecting activates LISTEN before requesting automatic resync, and close cancels retries', async () => {
  const { relay, clients, timeline } = fixture();
  await relay.start(); relay.retryDelay = 1;
  clients[0].emit('error', new Error('Connection interrupted'));
  for (let i = 0; i < 30 && !timeline.includes('resync'); i++) await delay(5);
  assert.deepEqual(timeline, ['connect', 'listen', 'connect', 'listen', 'resync']);
  assert.equal(relay.connected, true); assert.equal(clients[0].ended, true);
  await relay.close(); const count = clients.length;
  clients[1].emit('end'); await delay(10);
  assert.equal(clients.length, count); assert.equal(relay.connected, false);
});

test('standalone publications use SQL parameters and fail clearly while disconnected', async () => {
  const { relay, clients } = fixture();
  await assert.rejects(relay.publish('{}'), /disconnected/);
  await relay.start(); const payload = encodeInvalidation('other', 'security:alert', ['role:OWNER']);
  await relay.publish(payload);
  assert.deepEqual(clients[0].values, [REALTIME_CHANNEL, payload]);
  await relay.close();
});
