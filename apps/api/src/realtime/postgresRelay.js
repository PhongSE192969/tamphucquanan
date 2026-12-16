import crypto from 'node:crypto';
import pg from 'pg';

export const REALTIME_CHANNEL = 'tamphuc_realtime_v1';

// Relay invalidations, never tokens, QR secrets, or financial payloads. Clients
// reload through the existing authenticated APIs, including for very large events.
export function encodeInvalidation(sourceId, eventName, rooms) {
  return JSON.stringify({ version: 1, sourceId, eventId: crypto.randomUUID(), change: eventName, rooms: [...new Set(rooms)] });
}

export class PostgresRelay {
  constructor({ connectionString, sourceId, onInvalidation, onReconnect, createClient }) {
    this.connectionString = connectionString;
    this.sourceId = sourceId;
    this.onInvalidation = onInvalidation;
    this.onReconnect = onReconnect;
    this.createClient = createClient || ((config) => new pg.Client(config));
    this.client = null;
    this.connected = false;
    this.closed = false;
    this.readyOnce = false;
    this.retryDelay = 500;
    this.retryTimer = null;
  }

  async start() {
    const client = this.createClient({
      connectionString: this.connectionString,
      application_name: `tamphuc-realtime-${process.pid}`,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      keepAlive: true,
    });
    this.client = client;
    const disconnected = () => {
      if (this.client !== client || this.closed) return;
      this.client = null;
      this.connected = false;
      client.end().catch(() => {});
      this.scheduleReconnect();
    };
    client.on('error', disconnected);
    client.on('end', disconnected);
    client.on('notification', (message) => {
      if (this.closed || this.client !== client || message.channel !== REALTIME_CHANNEL) return;
      try {
        const packet = JSON.parse(message.payload);
        if (packet.version !== 1 || packet.sourceId === this.sourceId ||
            typeof packet.sourceId !== 'string' || typeof packet.eventId !== 'string' ||
            typeof packet.change !== 'string' || !Array.isArray(packet.rooms) || !packet.rooms.length ||
            packet.rooms.some((room) => typeof room !== 'string' || !/^(staff:all|role:[A-Z_]+|session:[\w-]+|receipt:[\w-]+|customer:menu)$/.test(room))) return;
        this.onInvalidation(packet);
      } catch { /* Malformed notifications cannot interrupt Socket.IO or API transactions. */ }
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${REALTIME_CHANNEL}`);
      if (this.closed || this.client !== client) { await client.end(); return; }
      this.connected = true;
      this.retryDelay = 500;
      const reconnecting = this.readyOnce;
      this.readyOnce = true;
      // LISTEN is active before clients resync, closing the reconnect data gap.
      if (reconnecting) this.onReconnect();
    } catch (error) {
      if (this.client === client) this.client = null;
      this.connected = false;
      await client.end().catch(() => {});
      throw error;
    }
  }

  scheduleReconnect() {
    if (this.closed || this.retryTimer) return;
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      try { await this.start(); }
      catch { this.scheduleReconnect(); }
    }, this.retryDelay);
    this.retryTimer.unref?.();
    this.retryDelay = Math.min(this.retryDelay * 2, 5000);
  }

  async publish(payload) {
    if (!this.connected || !this.client) throw new Error('Realtime relay is disconnected');
    await this.client.query('SELECT pg_notify($1, $2)', [REALTIME_CHANNEL, payload]);
  }

  async close() {
    this.closed = true;
    this.connected = false;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const client = this.client;
    this.client = null;
    if (client) await client.end();
  }
}
