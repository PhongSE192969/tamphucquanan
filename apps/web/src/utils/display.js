import { formatVnd, BILL_STATUS_LABELS_VI, SHIFT_STATUS_LABELS_VI, ORDER_STATUS_LABELS_VI } from '@qr-restaurant/shared';

const dateOptions = { timeZone: 'Asia/Ho_Chi_Minh' };

export function displayDate(value) {
  if (!value) return 'Chưa ghi nhận';
  // Date-only values represent a calendar day, not the browser's timezone.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00+07:00` : value);
  return Number.isNaN(date.getTime()) ? 'Chưa ghi nhận' : date.toLocaleDateString('vi-VN', dateOptions);
}

export function displayTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString('vi-VN', { ...dateOptions, hour: '2-digit', minute: '2-digit' });
}

export function shiftName(shift) {
  const name = shift?.shiftNameVi?.trim();
  return !name ? 'Ca làm việc' : /^E2E[ _-]*LOCAL/i.test(name) ? 'Ca kiểm thử' : name;
}

// Internal identifiers belong in API records; staff see the action and its context.
export function displayText(value = '') {
  return String(value ?? '').replace(/\b(?:CA-\d{8}-[A-Z0-9-]+|[A-Z]{2,8}-[a-f0-9]{8,}-[a-f0-9-]+|(?:HD|DH)[A-Z0-9]{8,}|(?:KBTM|DSCA|LED|HT|KT)-[A-Z0-9]+)\b/gi, '')
    .replace(/\bE2E[ _-]*LOCAL(?: lượt \d+)?\s*[:—-]?\s*/gi, 'Kiểm thử: ').replace(/\bCASH\b/g, 'tiền mặt').replace(/\bVIETQR\b/g, 'chuyển khoản').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

const labels = {
  EMPLOYEE_CREATED: 'Thêm nhân viên', EMPLOYEE_UPDATED: 'Cập nhật nhân viên', RESTAURANT_SETTINGS_UPDATED: 'Cập nhật nhà hàng', OWNER_BANK_ACCOUNT_UPDATED: 'Cập nhật ngân hàng', MENU_CATEGORY_CREATED: 'Thêm nhóm món', MENU_ITEM_CREATED: 'Thêm món', MENU_ITEM_UPDATED: 'Sửa món', MENU_AVAILABILITY_CHANGED: 'Đổi tình trạng món', RESTAURANT_TABLE_CREATED: 'Thêm bàn', TABLE_QR_TOKEN_REGENERATED: 'Tạo lại mã QR', TABLE_SESSION_OPENED_BY_QR: 'Khách quét mã QR', BILL_UNLOCKED_FOR_ADDON_ORDER: 'Khách gọi thêm món', CUSTOMER_CASH_DECLARED: 'Khách báo số tiền đưa', CASH_DECLARATION_REJECTED_BY_STAFF: 'Chưa nhận tiền khách báo', VIETQR_GENERATED: 'Tạo mã chuyển khoản', BILL_DISCOUNT_APPLIED: 'Giảm giá hóa đơn', CASH_DRAWER_MOVEMENT_RECORDED: 'Ghi thu chi trong ca', VERIFIED_BANK_RECEIPT: 'Nhận chuyển khoản', BANK_TRANSFER_REVENUE: 'Bán hàng qua chuyển khoản', CASH_DRAWER: 'Tiền mặt', BANK_ACCOUNT: 'Tài khoản ngân hàng', SALES_REVENUE: 'Doanh thu', REFUND_CONTRA: 'Tiền hoàn cho khách',
  CASH_DRAWER_COLLECTION: 'Thu tiền mặt', CASH_SALE_REVENUE: 'Bán hàng', CASH_REFUND_OUTFLOW: 'Hoàn tiền mặt', BANK_REFUND_OUTFLOW: 'Hoàn tiền chuyển khoản', SALES_REFUND_CONTRA: 'Giảm doanh thu do hoàn tiền',
  BANK_RECEIPT: 'Nhận chuyển khoản', BANK_SALE_REVENUE: 'Bán hàng qua chuyển khoản',
  STAFF_LOGIN_SUCCESS: 'Đăng nhập', STAFF_LOGIN_FAILED: 'Đăng nhập không thành công', SHIFT_OPENED: 'Mở ca', SHIFT_RECONCILED_BALANCED: 'Chốt ca khớp tiền', SHIFT_RECONCILED_WITH_DISCREPANCY: 'Chốt ca có chênh lệch', SHIFT_DISCREPANCY_APPROVED_BY_MANAGER: 'Duyệt chênh lệch cuối ca',
  CUSTOMER_ORDER_SUBMITTED: 'Khách gọi món', TABLE_SESSION_ACTIVATED_BY_STAFF: 'Xác nhận khách tại bàn', ORDER_STATUS_UPDATED: 'Cập nhật tiến độ món', ORDER_CANCELLED: 'Hủy đơn', ORDER_ITEM_CANCELLED: 'Hủy món', POST_PAYMENT_REFUND_ISSUED: 'Hoàn tiền cho khách',
  USER: 'Nhân viên', BILL: 'Hóa đơn', ORDER: 'Đơn gọi món', ORDER_ITEM: 'Món ăn', SHIFT: 'Ca làm việc', SHIFT_RECONCILIATION: 'Kiểm tiền cuối ca', TABLE_SESSION: 'Lượt khách', MENU_ITEM: 'Món ăn', RESTAURANT_TABLE: 'Bàn ăn',
};
export function displayLabel(code, fallback = 'Hoạt động khác') { return labels[code] || fallback; }

export function auditDetails(log) {
  let state;
  try { state = typeof log.newStateJson === 'string' ? JSON.parse(log.newStateJson) : log.newStateJson; } catch { return []; }
  if (!state || typeof state !== 'object') return [];
  const fields = { openingCashBalanceVnd: 'Tiền đầu ca', expectedClosingCashVnd: 'Tiền két theo sổ', actualCountedCashVnd: 'Tiền đếm được', cashDiscrepancyVnd: 'Chênh lệch', refundAmountVnd: 'Tiền hoàn', totalRefundedVnd: 'Tổng tiền đã hoàn', totalAmountVnd: 'Tổng tiền', billTotalVnd: 'Tổng hóa đơn', discountVnd: 'Giảm giá', amountVnd: 'Số tiền', itemCount: 'Số món', batchNumber: 'Lần gọi' };
  const rows = Object.entries(fields).filter(([key]) => typeof state[key] === 'number').map(([key, label]) => [label, key.endsWith('Vnd') ? formatVnd(state[key]) : String(state[key])]);
  const status = state.shiftStatus || state.billStatus || state.status;
  const statusLabel = SHIFT_STATUS_LABELS_VI[status] || BILL_STATUS_LABELS_VI[status] || ORDER_STATUS_LABELS_VI[status];
  if (statusLabel) rows.push(['Tình trạng', statusLabel]);
  return rows;
}
