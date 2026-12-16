// ============================================================================
// FRONTEND API CLIENT & SOCKET.IO CONNECTOR
// ============================================================================

import { io } from 'socket.io-client';

const API_BASE = '/api/v1';

export function getStoredStaffToken() {
  return localStorage.getItem('qr_staff_token') || '';
}

export function setStoredStaffAuth(token, user) {
  if (token) {
    localStorage.setItem('qr_staff_token', token);
    localStorage.setItem('qr_staff_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('qr_staff_token');
    localStorage.removeItem('qr_staff_user');
  }
}

export function getStoredStaffUser() {
  try {
    const raw = localStorage.getItem('qr_staff_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const staffToken = getStoredStaffToken();
  if (staffToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${staffToken}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      // Closed-session receipts use HTTP 410, which browsers may otherwise cache.
      cache: 'no-store',
      signal: options.signal || AbortSignal.timeout(20000),
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (cause) {
    const error = new Error(options.body
      ? 'Chưa nhận được phản hồi từ máy chủ. Kiểm tra lại hóa đơn trước khi thử lại; yêu cầu có thể đã được ghi nhận.'
      : 'Không kết nối được với máy chủ. Vui lòng thử lại.');
    error.code = 'NETWORK_ERROR';
    error.cause = cause;
    throw error;
  }

  let json;
  try {
    json = await response.json();
  } catch (cause) {
    const error = new Error(options.body
      ? 'Kết nối bị ngắt khi nhận phản hồi. Kiểm tra lại hóa đơn trước khi thử lại; yêu cầu có thể đã được ghi nhận.'
      : 'Không đọc được dữ liệu từ máy chủ. Vui lòng thử lại.');
    error.code = 'NETWORK_ERROR';
    error.cause = cause;
    throw error;
  }

  if (!response.ok || json.success === false) {
    const err = new Error(json?.error?.message || 'Yêu cầu thất bại.');
    err.code = json?.error?.code || 'API_ERROR';
    err.details = json?.error?.details || null;
    err.status = response.status;
    throw err;
  }

  return json.data;
}

let socketInstance = null;

export function getSocket() {
  if (!socketInstance) {
    socketInstance = io('/', {
      transports: ['websocket', 'polling'],
    });
  }
  return socketInstance;
}
