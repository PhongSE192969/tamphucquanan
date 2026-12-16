// ============================================================================
// SOCKET.IO REAL-TIME EVENT HUB
// Phát sự kiện thời gian thực theo phòng (room) được phân quyền chặt chẽ
// ============================================================================

import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { dbStore } from '../db/repository.js';
import { SESSION_STATUS } from '@qr-restaurant/shared';
import crypto from 'node:crypto';
import { PostgresRelay, REALTIME_CHANNEL, encodeInvalidation } from './postgresRelay.js';

class SocketHub {
  constructor() {
    this.io = null;
    this.eventSeq = 1;
    this.sourceId = crypto.randomUUID();
    this.relay = null;
  }

  init(httpServer) {
    this.io = new Server(httpServer, {
      cors: {
        origin: true,
        credentials: true,
      },
    });

    this.io.on('connection', (socket) => {
      // Cho phép nhân viên đăng ký kênh theo Role thông qua JWT
      socket.on('auth:staff', async (token) => {
        const attempt = (socket.data.authAttempt || 0) + 1;
        socket.data.authAttempt = attempt;
        try {
          socket.leave('staff:all');
          for (const room of socket.rooms) if (room.startsWith('role:')) socket.leave(room);
          socket.data.user = null;
          if (!token) throw new Error('Missing staff token');
          const decoded = jwt.verify(token, env.JWT_SECRET);
          await dbStore.withReadSnapshot(() => {
            if (socket.data.authAttempt !== attempt || !socket.connected) return;
            const user = dbStore.state.users.find((entry) => entry.id === decoded.userId && entry.isActive);
            if (!user) throw new Error('Inactive staff account');
            socket.data.user = { userId: user.id, roleCode: user.roleCode };
            socket.join('staff:all');
            socket.join(`role:${user.roleCode}`);
            socket.emit('auth:staff:ok', socket.data.user);
          });
        } catch {
          if (socket.data.authAttempt === attempt) socket.emit('auth:staff:error', { message: 'Phiên đăng nhập Socket không hợp lệ.' });
        }
      });

      // Cho phép khách hàng tại bàn đăng ký kênh phiên bàn (tableSessionId + accessToken)
      const joinCustomer = async (payload, receiptOnly = false) => {
        const errorEvent = receiptOnly ? 'join:receipt:error' : 'join:table-session:error';
        try {
          await dbStore.withReadSnapshot(() => {
            const { tableSessionId, customerAccessToken } = payload || {};
            const session = typeof tableSessionId === 'string' && typeof customerAccessToken === 'string'
              ? dbStore.state.tableSessions.find((entry) => entry.id === tableSessionId)
              : null;
            if (!session || !customerAccessToken || session.customerAccessToken !== customerAccessToken) {
              socket.emit(errorEvent, { message: 'Phiên truy cập bàn không hợp lệ hoặc đã kết thúc.' });
              return;
            }
            socket.join(`receipt:${tableSessionId}`);
            socket.data.customerSessionId = tableSessionId;
            if (!receiptOnly && [SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(session.status)) {
              // Payment may commit while this client is still joining. Keep its
              // authenticated receipt live without reopening the ordering room.
              socket.emit('joined:receipt', { tableSessionId });
              socket.emit(errorEvent, { message: 'Phiên phục vụ đã kết thúc. Quý khách có thể xem lại hóa đơn.' });
              return;
            }
            if (!receiptOnly) {
              socket.join(`session:${tableSessionId}`);
              socket.join('customer:menu');
            }
            socket.emit(receiptOnly ? 'joined:receipt' : 'joined:table-session', { tableSessionId });
          });
        } catch {
          socket.emit(errorEvent, { message: 'Không tải được phiên bàn. Vui lòng kết nối lại.' });
        }
      };
      socket.on('join:table-session', (payload) => joinCustomer(payload));
      socket.on('join:receipt', (payload) => joinCustomer(payload, true));
    });

    return this.io;
  }

  emitEvent(eventName, payload, rooms = ['staff:all']) {
    if (eventName.startsWith('menu:')) rooms = [...new Set([...rooms, 'customer:menu'])];
    const seq = this.eventSeq++;
    const enrichedPayload = {
      ...structuredClone(payload),
      _eventSeq: seq,
      _emittedAt: new Date().toISOString(),
    };
    if (!this.io) return enrichedPayload;

    const notify = () => {
      this.io?.to(rooms.length === 1 ? rooms[0] : rooms).emit(eventName, enrichedPayload);
    };
    const invalidation = encodeInvalidation(this.sourceId, eventName, rooms);
    const publish = () => this.relay?.publish(invalidation).catch(() => {
      console.error('Không gửi được tín hiệu cập nhật giữa các API.');
    });
    // Access violations must still alert the owner when the attempted change is rejected.
    if (eventName === 'security:alert') { notify(); publish(); }
    else {
      if (this.relay && !dbStore.queueNotification(REALTIME_CHANNEL, invalidation)) publish();
      dbStore.afterCommit(notify);
    }
    return enrichedPayload;
  }

  async startRelay() {
    this.relay = new PostgresRelay({
      connectionString: env.REALTIME_DATABASE_URL,
      sourceId: this.sourceId,
      onInvalidation: ({ rooms, eventId, change }) => this.io?.to(rooms).emit('sync:required', { eventId, change }),
      onReconnect: () => {
        for (const socket of this.io?.sockets.sockets.values() || []) {
          if (socket.data.user || socket.data.customerSessionId) socket.emit('sync:required', { reason: 'relay-reconnected' });
        }
      },
    });
    await this.relay.start();
  }

  async close() {
    await this.relay?.close();
    this.relay = null;
    if (this.io) await new Promise((resolve) => this.io.close(resolve));
    this.io = null;
  }
}

export const socketHub = new SocketHub();
