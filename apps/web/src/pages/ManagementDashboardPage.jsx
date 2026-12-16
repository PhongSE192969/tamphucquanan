// ============================================================================
// CENTRAL MANAGEMENT, CASHIER, KITCHEN & OWNER DASHBOARD (100% TIẾNG VIỆT)
// Bao gồm 7 phân hệ vận hành thực tế:
//   1. Tổng quan Tài chính Chủ quán (5 chỉ số tài chính độc lập + Sổ cái + Ngoại lệ)
//   2. Sơ đồ Bàn & Mã QR (10 bàn, In mã QR, Xác nhận bàn có khách)
//   3. Thu ngân & Xác nhận Thanh toán (Bước 2 Tiền mặt + Xác thực VietQR + Hoàn tiền)
//   4. Màn hình Bếp KDS (Nhận đơn, Đang nấu, Đã xong, Đã phục vụ, Báo hết món)
//   5. Quản lý Thực đơn (Thêm/Sửa món, Bật/Tắt Đang bán / Tạm hết hàng / Ngừng KD)
//   6. Quản lý Ca & Đối soát Két tiền Cuối ca (Bước 3: Mở ca, Thu/Chi két, Đếm tiền & Khóa sổ)
//   7. Nhân sự, Nhật ký Kiểm toán & Cấu hình Ngân hàng VietQR (Owner-only)
// ============================================================================

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { displayDate, displayTime, shiftName, displayText, displayLabel, auditDetails } from '../utils/display.js';
import StaffWorkspace from '../components/StaffWorkspace.jsx';
import Pagination, { usePagination } from '../components/Pagination.jsx';
import {
  LayoutDashboard,
  QrCode,
  Banknote,
  ChefHat,
  UtensilsCrossed,
  Vault,
  ShieldAlert,
  LogOut,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Plus,
  Building2,
  FileText,
  Users,
  Sparkles,
  ArrowUpRight,
  Lock,
  Search,
  X,
} from 'lucide-react';
import {
  ROLES,
  ROLE_LABELS_VI,
  TABLE_STATUS_LABELS_VI,
  SESSION_STATUS,
  SESSION_STATUS_LABELS_VI,
  MENU_AVAILABILITY,
  MENU_AVAILABILITY_LABELS_VI,
  ORDER_STATUS,
  ORDER_STATUS_LABELS_VI,
  BILL_STATUS,
  BILL_STATUS_LABELS_VI,
  CASH_DECLARATION_STATUS,
  CASH_DECLARATION_STATUS_LABELS_VI,
  CASH_DISCREPANCY_REASONS,
  BANK_TRANSFER_STATUS_LABELS_VI,
  SHIFT_STATUS,
  SHIFT_STATUS_LABELS_VI,
  CASH_MOVEMENT_TYPE,
  CASH_MOVEMENT_TYPE_LABELS_VI,
  formatVnd,
} from '@qr-restaurant/shared';
import { apiRequest, getSocket, setStoredStaffAuth } from '../api/client.js';

export default function ManagementDashboardPage({ user, onLogout }) {
  const defaultSection =
    user.roleCode === ROLES.KITCHEN_STAFF
      ? 'KITCHEN'
      : user.roleCode === ROLES.CASHIER_STAFF
      ? 'PAYMENTS'
      : 'OVERVIEW';

  const [activeSection, setActiveSectionState] = useState(defaultSection);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const qrDialogRef = useRef(null);
  const paymentDetailRef = useRef(null);
  const bankConfigInitialized = useRef(false);
  const loadedShiftId = useRef(null);
  const setActiveSection = (section) => {
    setActiveSectionState(section);
    setSearch('');
    setStatusFilter('');
  };
  const [healthInfo, setHealthInfo] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [menuAdmin, setMenuAdmin] = useState({ categories: [], items: [], availabilityLogs: [] });
  const [shiftsData, setShiftsData] = useState({ activeShift: null, shifts: [] });
  const [employees, setEmployees] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settingsData, setSettingsData] = useState({ restaurant: null, activeBankConfig: null, supportedBanks: [] });

  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  // Form states: Step 2 Cash Confirmation
  const [selectedBillForCash, setSelectedBillForCash] = useState(null);
  const [cashRequestKey, setCashRequestKey] = useState('');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [cashChangeInput, setCashChangeInput] = useState('0');
  const [discrepancyReasonCode, setDiscrepancyReasonCode] = useState('CUSTOMER_FOUND_EXACT_CHANGE');
  const [discrepancyExplanation, setDiscrepancyExplanation] = useState('');

  // Form states: Manual VietQR Verification
  const [selectedTransferForVerify, setSelectedTransferForVerify] = useState(null);
  const [verifiedBankAmountInput, setVerifiedBankAmountInput] = useState('');
  const [externalBankTxnIdInput, setExternalBankTxnIdInput] = useState('');
  const [bankVerifyNoteInput, setBankVerifyNoteInput] = useState('');
  const [overpaymentResolution, setOverpaymentResolution] = useState('RETURN_CASH_FROM_DRAWER');

  // Form states: Post-payment Refund
  const [selectedBillForRefund, setSelectedBillForRefund] = useState(null);
  const [refundRequestKey, setRefundRequestKey] = useState('');
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundChannelInput, setRefundChannelInput] = useState('CASH');
  const [refundReasonInput, setRefundReasonInput] = useState('');

  // Form states: Step 3 Shift Reconciliation & Movements
  const [actualCountedCashInput, setActualCountedCashInput] = useState('');
  const [cashierReconExplanation, setCashierReconExplanation] = useState('');
  const [managerReconNote, setManagerReconNote] = useState('');
  const [shiftApprovalNotes, setShiftApprovalNotes] = useState({});
  const [newShiftName, setNewShiftName] = useState('');
  const [newShiftOpeningCash, setNewShiftOpeningCash] = useState('');
  const [movementTypeInput, setMovementTypeInput] = useState(CASH_MOVEMENT_TYPE.CASH_EXPENSE);
  const [movementAmountInput, setMovementAmountInput] = useState('');
  const [movementReasonInput, setMovementReasonInput] = useState('');

  // Form states: New Menu Item
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuCategory, setNewMenuCategory] = useState('');
  const [newMenuPrice, setNewMenuPrice] = useState('');
  const [newMenuDesc, setNewMenuDesc] = useState('');

  // Form states: New Restaurant Table
  const [newTableCode, setNewTableCode] = useState('');
  const [newTableName, setNewTableName] = useState('');
  const [newTableArea, setNewTableArea] = useState('');
  const [newTableSeats, setNewTableSeats] = useState('4');

  // Form states: Owner Bank Account Update
  const [bankBinInput, setBankBinInput] = useState('970436');
  const [bankAccNumberInput, setBankAccNumberInput] = useState('');
  const [bankHolderInput, setBankHolderInput] = useState('');
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');

  // Form states: Supabase Connection Config
  const [supabaseDbUrlInput, setSupabaseDbUrlInput] = useState('');
  const [supabaseDirectUrlInput, setSupabaseDirectUrlInput] = useState('');
  const [supabaseTestStatus, setSupabaseTestStatus] = useState(null);

  // Modal Print QR
  const [qrModalTable, setQrModalTable] = useState(null);
  const closeQrModal = () => {
    qrDialogRef.current?.close();
    setQrModalTable(null);
  };

  const notify = useCallback((message, type = 'success') => setToast({ message: displayText(message), type }), []);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    if (qrModalTable && !qrDialogRef.current?.open) qrDialogRef.current?.showModal();
  }, [qrModalTable]);
  useEffect(() => {
    if (activeSection !== 'PAYMENTS' || (!selectedBillForCash && !selectedTransferForVerify && !selectedBillForRefund)) return;
    const form = paymentDetailRef.current?.querySelector('form');
    form?.scrollIntoView({ block: 'start', behavior: 'auto' });
    form?.querySelector('input, select')?.focus({ preventScroll: true });
  }, [activeSection, selectedBillForCash, selectedTransferForVerify, selectedBillForRefund]);

  const isManagerOrOwner = [ROLES.OWNER, ROLES.MANAGER].includes(user.roleCode);

  const loadAllData = useCallback(async () => {
    setRefreshing(true);
    setLoadError('');
    try {
      const promises = [
        apiRequest('/health'),
        apiRequest('/tables'),
        apiRequest('/orders'),
        apiRequest('/menu/admin'),
      ];

      const [healthRes, tablesRes, ordersRes, menuRes] = await Promise.all(promises);
      setHealthInfo(healthRes);
      setTables(tablesRes.tables || []);
      setOrders(ordersRes.orders || []);
      setMenuAdmin(menuRes);
      setNewMenuCategory((current) => menuRes.categories.some((category) => category.id === current)
        ? current : menuRes.categories[0]?.id || '');

      if (user.roleCode !== ROLES.KITCHEN_STAFF) {
        const shiftsRes = await apiRequest('/shifts');
        setShiftsData(shiftsRes);
        if (loadedShiftId.current !== (shiftsRes.activeShift?.id || null)) {
          loadedShiftId.current = shiftsRes.activeShift?.id || null;
          setActualCountedCashInput('');
          setCashierReconExplanation('');
          setManagerReconNote('');
        }
      }

      if (isManagerOrOwner) {
        const [dashRes, empRes, audRes, setRes] = await Promise.all([
          apiRequest('/dashboard/financial'),
          apiRequest('/employees'),
          apiRequest('/audit-logs'),
          apiRequest('/settings'),
        ]);
        setDashboardData(dashRes);
        setEmployees(empRes.employees || []);
        setAuditLogs(audRes.auditLogs || []);
        setSettingsData(setRes);
        if (setRes.activeBankConfig && !bankConfigInitialized.current) {
          bankConfigInitialized.current = true;
          setBankBinInput(setRes.activeBankConfig.bankBin);
          setBankAccNumberInput(setRes.activeBankConfig.accountNumber);
          setBankHolderInput(setRes.activeBankConfig.accountHolderName);
        }
      }
      setLastUpdated(new Date());
    } catch (err) {
      setLoadError(err.message || 'Không thể tải dữ liệu. Vui lòng thử lại.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user.roleCode, isManagerOrOwner]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Rejoin protected staff rooms after every reconnect, and refresh changes from other roles.
  useEffect(() => {
    const socket = getSocket();
    const authenticate = () => {
      const token = localStorage.getItem('qr_staff_token');
      if (token) socket.emit('auth:staff', token);
    };
    let refreshTimer;
    // A burst of payments/orders should refresh the dashboard once, rather than
    // launch nine HTTP requests for every individual event.
    const handleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        loadAllData();
      }, 300);
    };
    const handleConnect = () => {
      authenticate();
      handleRefresh();
    };
    const handleNewOrder = (payload) => {
      notify(`Đơn gọi món mới từ Bàn ${payload.tableCode}!`, 'success');
      handleRefresh();
    };
    const handleCashDeclared = (payload) => {
      notify(
        `Bàn ${payload.tableCode} khai báo thanh toán tiền mặt: Khách đưa ${formatVnd(
          payload.declaration.declaredCashTenderedVnd
        )} (Cần thối ${formatVnd(payload.declaration.expectedChangeVnd)})!`,
        'warning'
      );
      handleRefresh();
    };
    const handleTransferClaimed = (payload) => {
      notify(
        `Bàn ${payload.tableCode} báo đã chuyển khoản VietQR (${formatVnd(
          payload.expectedAmountVnd
        )}). Vui lòng kiểm tra biến động số dư ngân hàng!`,
        'warning'
      );
      handleRefresh();
    };
    const handleSecurityAlert = (payload) => {
      notify(payload.message, 'error');
      handleRefresh();
    };
    const handleSync = (payload) => {
      if (payload?.change === 'security:alert') notify('Có thao tác thay đổi tài khoản nhận tiền bị chặn. Vui lòng kiểm tra.', 'error');
      handleRefresh();
    };
    const refreshEvents = [
      'order:status_changed', 'order:item_cancelled',
      'table:session_opened', 'table:created', 'session:activated',
      'menu:updated', 'menu:availability_changed',
      'bill:unlocked', 'bill:discount_updated',
      'payment:cash_confirmed', 'payment:cash_declaration_rejected', 'payment:refunded',
      'payment:vietqr_generated', 'payment:vietqr_verified', 'payment:vietqr_rejected',
      'shift:opened', 'shift:reconciled', 'shift:closed', 'shift:cash_movement_recorded',
      'auth:staff:ok',
    ];
    socket.on('connect', handleConnect);
    socket.on('order:new', handleNewOrder);
    socket.on('payment:cash_declared', handleCashDeclared);
    socket.on('payment:vietqr_customer_claimed', handleTransferClaimed);
    socket.on('security:alert', handleSecurityAlert);
    socket.on('sync:required', handleSync);
    for (const event of refreshEvents) socket.on(event, handleRefresh);
    if (socket.connected) authenticate();

    return () => {
      clearTimeout(refreshTimer);
      socket.off('connect', handleConnect);
      socket.off('order:new', handleNewOrder);
      socket.off('payment:cash_declared', handleCashDeclared);
      socket.off('payment:vietqr_customer_claimed', handleTransferClaimed);
      socket.off('security:alert', handleSecurityAlert);
      socket.off('sync:required', handleSync);
      for (const event of refreshEvents) socket.off(event, handleRefresh);
    };
  }, [loadAllData, notify]);

  // ============================================================================
  // HANDLERS
  // ============================================================================

  const handleActivateSession = async (sessionId) => {
    setBusy(true);
    try {
      await apiRequest(`/tables/sessions/${sessionId}/activate`, { method: 'POST' });
      notify('Đã kích hoạt phiên bàn và chuyển đơn xuống bếp!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOrderStatusChange = async (orderId, status) => {
    let cancelReason = null;
    if (status === ORDER_STATUS.CANCELLED) {
      cancelReason = window.prompt('Nhập lý do hủy đơn gọi món:', 'Khách yêu cầu hủy món');
      if (!cancelReason) return;
    }
    setBusy(true);
    try {
      await apiRequest(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status, cancelReason },
      });
      notify(`Đã cập nhật trạng thái đơn sang: ${ORDER_STATUS_LABELS_VI[status]}`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrderItem = async (orderItemId, itemNameVi, markOutOfStock = false) => {
    const defaultReason = markOutOfStock
      ? `Bếp báo hết nguyên liệu món ${itemNameVi}`
      : 'Khách đổi ý hủy món';
    const reason = window.prompt(`Nhập lý do hủy món "${itemNameVi}":`, defaultReason);
    if (!reason) return;
    setBusy(true);
    try {
      await apiRequest(`/orders/items/${orderItemId}/cancel`, {
        method: 'POST',
        body: {
          cancelReason: reason,
          markMenuItemOutOfStock: markOutOfStock,
        },
      });
      notify(
        markOutOfStock
          ? `Đã hủy món "${itemNameVi}" khỏi hóa đơn và chuyển món sang Tạm hết hàng!`
          : `Đã hủy món "${itemNameVi}" và cập nhật lại hóa đơn!`,
        'success'
      );
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openStep2CashModal = (tableObj) => {
    const bill = tableObj.activeBill;
    const decl = tableObj.pendingCashDeclaration;
    if (!bill) return;
    setCashRequestKey(crypto.randomUUID());
    setSelectedTransferForVerify(null);
    setSelectedBillForRefund(null);
    setSelectedBillForCash({
      bill,
      declaration: decl,
      tableCode: tableObj.tableCode,
    });
    const initialReceived = decl ? decl.declaredCashTenderedVnd : bill.balanceDueVnd;
    setCashReceivedInput(String(initialReceived));
    setCashChangeInput(String(Math.max(0, initialReceived - bill.balanceDueVnd)));
    setDiscrepancyExplanation('');
  };

  // BƯỚC 2: XÁC NHẬN THU TIỀN MẶT VẬT LÝ
  const handleConfirmStaffCash = async (e) => {
    e.preventDefault();
    if (!selectedBillForCash || busy) return;
    setBusy(true);
    try {
      const received = Number(cashReceivedInput);
      const change = Number(cashChangeInput);
      await apiRequest('/payments/cash-confirmation', {
        method: 'POST',
        body: {
          billId: selectedBillForCash.bill.id,
          declarationId: selectedBillForCash.declaration?.id || null,
          actualCashReceivedVnd: received,
          actualChangeReturnedVnd: change,
          discrepancyReasonCode,
          discrepancyExplanation,
          idempotencyKey: cashRequestKey,
        },
      });
      notify(
        `Đã xác nhận thu tiền mặt Bàn ${selectedBillForCash.tableCode}: Thực thu ${formatVnd(
          received - change
        )} vào két ca hiện tại!`,
        'success'
      );
      setSelectedBillForCash(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectCashDeclaration = async (declarationId) => {
    const reasonVi = window.prompt(
      'Nhập lý do từ chối khai báo tiền mặt của khách:',
      'Nhân viên chưa nhận được tiền mặt thực tế từ khách tại bàn'
    );
    if (!reasonVi) return;
    setBusy(true);
    try {
      await apiRequest(`/payments/cash-declaration/${declarationId}/reject`, {
        method: 'POST',
        body: { reasonVi },
      });
      notify('Đã từ chối khai báo tiền mặt chưa nhận tiền.', 'warning');
      setSelectedBillForCash(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyVietQrManual = async (e) => {
    e.preventDefault();
    if (!selectedTransferForVerify) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/payments/vietqr/${selectedTransferForVerify.id}/verify`, {
        method: 'POST',
        body: {
          verifiedAmountVnd: Math.trunc(Number(verifiedBankAmountInput)),
          externalBankTxnId: externalBankTxnIdInput,
          verificationNote: bankVerifyNoteInput,
          overpaymentResolution,
        },
      });
      notify(
        `Đã xác thực chuyển khoản VietQR cho hóa đơn ${res.bill.billCode} (${
          BILL_STATUS_LABELS_VI[res.bill.status]
        })!`,
        'success'
      );
      setSelectedTransferForVerify(null);
      setExternalBankTxnIdInput('');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueRefund = async (e) => {
    e.preventDefault();
    if (!selectedBillForRefund || busy) return;
    setBusy(true);
    try {
      await apiRequest('/payments/refund', {
        method: 'POST',
        body: {
          billId: selectedBillForRefund.id,
          refundAmountVnd: Number(refundAmountInput),
          idempotencyKey: refundRequestKey,
          paymentChannel: refundChannelInput,
          reasonVi: refundReasonInput,
        },
      });
      notify(`Đã hoàn ${formatVnd(Number(refundAmountInput))} cho bàn ${selectedBillForRefund.tableCode}.`, 'success');
      setSelectedBillForRefund(null);
      setRefundReasonInput('');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMenuAvailability = async (itemId, newStatus) => {
    setBusy(true);
    try {
      await apiRequest(`/menu/items/${itemId}/availability`, {
        method: 'PATCH',
        body: {
          availabilityStatus: newStatus,
          reasonNote: `Cập nhật sang ${MENU_AVAILABILITY_LABELS_VI[newStatus]}`,
        },
      });
      notify(`Đã cập nhật trạng thái món sang: ${MENU_AVAILABILITY_LABELS_VI[newStatus]}`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMenuItem = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/menu/items', {
        method: 'POST',
        body: {
          nameVi: newMenuName,
          categoryId: newMenuCategory,
          priceVnd: Math.trunc(Number(newMenuPrice)),
          descriptionVi: newMenuDesc || 'Món ngon đặc trưng chế biến trong ngày',
        },
      });
      setNewMenuName('');
      setNewMenuDesc('');
      notify('Đã thêm món mới vào thực đơn trên Supabase!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTable = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/tables', {
        method: 'POST',
        body: {
          tableCode: newTableCode,
          tableNameVi: newTableName || `Bàn ${newTableCode.toUpperCase()}`,
          areaNameVi: newTableArea,
          seatCapacity: Number(newTableSeats) || 4,
        },
      });
      setNewTableCode('');
      setNewTableName('');
      notify(`Đã tạo bàn ${res.table.tableCode} kèm mã QR bảo mật mới trên Supabase!`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateQrToken = async (tableId) => {
    setBusy(true);
    try {
      await apiRequest(`/tables/${tableId}/regenerate-qr`, {
        method: 'PATCH',
      });
      notify('Đã xoay khóa bảo mật và tạo lại mã QR mới cho bàn!', 'success');
      closeQrModal();
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectBankTransfer = async (transferId) => {
    const reasonVi = window.prompt(
      'Nhập lý do từ chối xác nhận chuyển khoản VietQR:',
      'Kiểm tra tài khoản ngân hàng của quán chưa nhận được khoản chuyển này'
    );
    if (!reasonVi) return;
    setBusy(true);
    try {
      await apiRequest(`/payments/vietqr/${transferId}/reject`, {
        method: 'POST',
        body: { reasonVi },
      });
      notify('Đã từ chối yêu cầu xác nhận chuyển khoản chưa vào tài khoản.', 'warning');
      setSelectedTransferForVerify(null);
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyBillDiscount = async (bill) => {
    const rawAmt = window.prompt(
      `Nhập số tiền giảm giá (VND) cho hóa đơn ${bill.billCode} (Tạm tính ${formatVnd(bill.subtotalVnd)}):`,
      String(bill.discountVnd || 20000)
    );
    if (rawAmt === null) return;
    const discountVnd = Math.trunc(Number(rawAmt));
    const discountReason =
      discountVnd > 0
        ? window.prompt('Nhập lý do giảm giá hóa đơn (Bắt buộc lưu kiểm toán):', 'Ưu đãi khách hàng thân thiết')
        : 'Xóa giảm giá';
    if (discountVnd > 0 && !discountReason) return;

    setBusy(true);
    try {
      await apiRequest(`/bills/${bill.id}/discount`, {
        method: 'POST',
        body: { discountVnd, discountReason },
      });
      notify(`Đã cập nhật giảm giá ${formatVnd(discountVnd)} cho hóa đơn ${bill.billCode}!`, 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordCashMovement = async (e) => {
    e.preventDefault();
    if (!shiftsData.activeShift) return;
    setBusy(true);
    try {
      await apiRequest(`/shifts/${shiftsData.activeShift.id}/cash-movements`, {
        method: 'POST',
        body: {
          movementType: movementTypeInput,
          amountVnd: Math.trunc(Number(movementAmountInput)),
          reasonVi: movementReasonInput,
        },
      });
      setMovementAmountInput('');
      setMovementReasonInput('');
      notify('Đã ghi nhận phiếu thu/chi tiền mặt tại két!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // BƯỚC 3: ĐỐI SOÁT KÉT TIỀN CUỐI CA
  const handleReconcileShift = async (e) => {
    e.preventDefault();
    if (!shiftsData.activeShift) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/shifts/${shiftsData.activeShift.id}/reconcile`, {
        method: 'POST',
        body: {
          actualCountedCashVnd: Math.trunc(Number(actualCountedCashInput)),
          cashierExplanation: cashierReconExplanation,
          managerReviewNote: managerReconNote,
        },
      });
      const diff = res.reconciliation.cashDiscrepancyVnd;
      notify(
        diff === 0
          ? 'Đối soát cuối ca KHỚP QUỸ 100% (Chênh lệch 0 ₫). Đã đóng và khóa sổ ca!'
          : `Đã ghi nhận đối soát cuối ca với chênh lệch ${formatVnd(diff)}. Trạng thái: ${
              SHIFT_STATUS_LABELS_VI[res.shift.status]
            }`,
        diff === 0 ? 'success' : 'warning'
      );
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNewShift = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/shifts/open', {
        method: 'POST',
        body: {
          shiftNameVi: newShiftName,
          openingCashBalanceVnd: Math.trunc(Number(newShiftOpeningCash)),
          cashierNote: 'Mở ca làm việc mới',
        },
      });
      notify('Đã mở ca làm việc mới thành công!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveShiftDiscrepancy = async (shiftId) => {
    const note = (shiftApprovalNotes[shiftId] || '').trim();
    if (note.length < 5) {
      notify('Nhập nhận xét phê duyệt ít nhất 5 ký tự trước khi khóa sổ ca.', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/shifts/${shiftId}/approve-discrepancy`, {
        method: 'POST',
        body: { managerApprovalNote: note },
      });
      notify('Đã phê duyệt và khóa sổ ca làm việc!', 'success');
      setShiftApprovalNotes((current) => ({ ...current, [shiftId]: '' }));
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateBankAccount = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/settings/bank-account', {
        method: 'PUT',
        body: {
          bankBin: bankBinInput,
          accountNumber: bankAccNumberInput,
          accountHolderName: bankHolderInput,
          ownerPassword: ownerPasswordInput,
        },
      });
      setOwnerPasswordInput('');
      notify('Đã cập nhật tài khoản ngân hàng nhận VietQR kèm chữ ký bảo mật HMAC!', 'success');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndConnectSupabase = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/settings/supabase', {
        method: 'POST',
        body: {
          databaseUrl: supabaseDbUrlInput,
          directUrl: supabaseDirectUrlInput || supabaseDbUrlInput,
        },
      });
      setSupabaseTestStatus(res);
      notify(res.message, res.supabaseConnected ? 'success' : 'warning');
      await loadAllData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const navItems = [
    ...(isManagerOrOwner
      ? [{ id: 'OVERVIEW', label: 'Tổng quan', icon: LayoutDashboard }]
      : []),
    { id: 'TABLES', label: 'Bàn & mã QR', icon: QrCode },
    ...(user.roleCode !== ROLES.KITCHEN_STAFF
      ? [{ id: 'PAYMENTS', label: 'Thu ngân', icon: Banknote }]
      : []),
    { id: 'KITCHEN', label: 'Bếp', icon: ChefHat },
    { id: 'MENU', label: 'Thực đơn', icon: UtensilsCrossed },
    ...(user.roleCode !== ROLES.KITCHEN_STAFF
      ? [{ id: 'SHIFTS', label: 'Ca làm việc', icon: Vault }]
      : []),
    ...(isManagerOrOwner
      ? [{ id: 'ADMIN', label: 'Nhân sự & hệ thống', icon: ShieldAlert }]
      : []),
  ];

  const activeShift = shiftsData.activeShift;
  const metrics = dashboardData?.metrics;

  const normalize = (value) => String(value ?? '').toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const matches = (...values) => normalize(values.join(' ')).includes(normalize(search.trim()));
  const resetKey = `${activeSection}:${search}:${statusFilter}`;
  const tableRows = tables.filter((table) => matches(table.tableCode, table.tableNameVi, table.areaNameVi) && (!statusFilter || table.status === statusFilter));
  const orderRows = orders.filter((order) => matches(order.orderCode, order.tableCode, ...order.items.map((item) => item.itemNameViSnapshot)) && (!statusFilter || order.status === statusFilter));
  const menuRows = menuAdmin.items.filter((item) => matches(item.nameVi, item.sku, item.categoryNameVi) && (!statusFilter || item.availabilityStatus === statusFilter));
  const pendingBills = tables.filter((table) => table.activeBill?.balanceDueVnd > 0 && matches(table.tableNameVi, table.tableCode, table.activeBill.billCode, displayDate(table.activeBill.createdAt)));
  const tablePages = usePagination(tableRows, 6, resetKey);
  const orderPages = usePagination(orderRows, 6, resetKey);
  const menuPages = usePagination(menuRows, 6, resetKey);
  const pendingPages = usePagination(pendingBills, 6, resetKey);
  const settledPages = usePagination((dashboardData?.settledBills || []).filter((bill) => matches(bill.billCode, bill.tableCode, displayDate(bill.createdAt))), 6, resetKey);
  const shiftPages = usePagination(shiftsData.shifts.filter((shift) => matches(shift.shiftCode, shift.shiftNameVi, shift.responsibleCashierName, shiftName(shift), displayDate(shift.operatingDate))), 6, resetKey);
  const employeePages = usePagination(employees.filter((employee) => matches(employee.fullName, employee.username, ROLE_LABELS_VI[employee.roleCode])), 6, resetKey);
  const auditPages = usePagination(auditLogs.filter((log) => matches(log.actionCode, log.entityType, log.reasonVi, ROLE_LABELS_VI[log.actorRole])), 6, resetKey);
  const exceptionPages = usePagination(dashboardData?.financialExceptions || [], 3, activeSection);
  const revenuePages = usePagination(dashboardData?.revenueByMenuItem || [], 3, activeSection);
  const staffRevenuePages = usePagination(dashboardData?.revenueByEmployee || [], 3, activeSection);
  const ledgerPages = usePagination(dashboardData?.recentLedgerEntries || [], 6, activeSection);
  const sectionDescriptions = {
    OVERVIEW: 'Xem doanh thu, tiền đã thu và các khoản cần kiểm tra.',
    TABLES: 'Quản lý bàn, phiên phục vụ và mã QR đặt món.',
    PAYMENTS: isManagerOrOwner ? 'Theo dõi hóa đơn, xác nhận thu tiền và xử lý hoàn tiền.' : 'Theo dõi hóa đơn và xác nhận tiền mặt đã nhận.',
    KITCHEN: 'Nhận đơn và cập nhật tiến độ chế biến theo từng bàn.',
    MENU: 'Cập nhật thực đơn và tình trạng phục vụ của từng món.',
    SHIFTS: 'Mở ca, ghi thu chi và kiểm tiền khi kết thúc ca.',
    ADMIN: 'Tra cứu nhân sự, nhật ký hoạt động và cấu hình nhà hàng.',
  };
  const sectionCounts = { TABLES: tableRows.length, PAYMENTS: pendingBills.length, KITCHEN: orderRows.length, MENU: menuRows.length, SHIFTS: shiftPages.total, ADMIN: employeePages.total };
  const filterOptions = activeSection === 'TABLES' ? TABLE_STATUS_LABELS_VI : activeSection === 'KITCHEN' ? ORDER_STATUS_LABELS_VI : activeSection === 'MENU' ? MENU_AVAILABILITY_LABELS_VI : null;
  const emptyList = (message) => <div className="staff-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>{message}</strong><span>{search || statusFilter ? 'Thử từ khóa khác hoặc bỏ bộ lọc.' : 'Dữ liệu mới sẽ xuất hiện tại đây khi có hoạt động.'}</span>{(search || statusFilter) && <button type="button" onClick={() => { setSearch(''); setStatusFilter(''); }}>Xóa bộ lọc</button>}</div>;

  return (
    <StaffWorkspace user={user} items={navItems} activeSection={activeSection} onNavigate={setActiveSection}
      activeShift={activeShift} refreshing={refreshing} lastUpdated={lastUpdated} onRefresh={loadAllData}
      onLogout={() => { setStoredStaffAuth(null, null); onLogout(); }} customerTable={tables[0]}>

      {/* Toast thông báo */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`staff-toast fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-xl text-xs font-bold max-w-md flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : toast.type === 'warning'
              ? 'bg-amber-600 text-white'
              : 'bg-emerald-600 text-white'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      <div className="staff-page-heading">
        <div><div className="staff-eyebrow">ĐIỀU HÀNH NHÀ HÀNG <span>/</span> {ROLE_LABELS_VI[user.roleCode]}</div>
          <h1>{navItems.find((item) => item.id === activeSection)?.label}{sectionCounts[activeSection] !== undefined && <span className="staff-count">{sectionCounts[activeSection]}</span>}</h1>
          <p>{sectionDescriptions[activeSection]}</p>
        </div>
        <div className="staff-live"><span className={loadError ? 'is-offline' : ''} />{refreshing ? 'Đang cập nhật…' : loadError ? 'Cần kết nối lại' : lastUpdated ? `Cập nhật ${lastUpdated.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : 'Đang kết nối…'}</div>
      </div>
      {activeSection !== 'OVERVIEW' && <div className="staff-toolbar">
        <label className="staff-search"><Search size={18} aria-hidden="true" /><input aria-label={`Tìm kiếm ${navItems.find((item) => item.id === activeSection)?.label.toLowerCase()}`} placeholder={{ TABLES: 'Tìm bàn hoặc khu vực…', PAYMENTS: 'Tìm bàn hoặc ngày…', KITCHEN: 'Tìm bàn hoặc món…', MENU: 'Tìm tên món…', SHIFTS: 'Tìm tên ca, ngày hoặc nhân viên…', ADMIN: 'Tìm nhân viên hoặc hoạt động…' }[activeSection]} value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearch('')}><X size={16} /></button>}</label>
        {filterOptions && <select aria-label="Lọc trạng thái" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Tất cả trạng thái</option>{Object.entries(filterOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
        {(search || statusFilter) && <button type="button" className="staff-clear-filter" onClick={() => { setSearch(''); setStatusFilter(''); }}>Xóa bộ lọc</button>}
      </div>}
      {loadError && <div className="staff-load-error" role="alert"><AlertTriangle size={20} /><div><strong>Không thể cập nhật dữ liệu</strong><p>{loadError}</p>{lastUpdated && <small>Đang hiển thị dữ liệu ở lần cập nhật thành công gần nhất.</small>}</div><button type="button" onClick={loadAllData} disabled={refreshing}>Thử lại</button></div>}
      {loading && <div className="staff-loading" role="status"><RefreshCw className="staff-spin" size={22} /><span>Đang tải dữ liệu nhà hàng…</span></div>}
      <div className="staff-section" hidden={loading || Boolean(loadError && !lastUpdated)}>
        {/* ====================================================================
            PHÂN HỆ 1: TỔNG QUAN & TÀI CHÍNH CHỦ QUÁN (OWNER FINANCIAL DASHBOARD)
           ==================================================================== */}
        {activeSection === 'OVERVIEW' && metrics && (
          <div className="space-y-6">
            {/* 5 Chỉ số tài chính tách biệt chuẩn kế toán */}
            <div className="staff-metrics">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
                <div className="text-xs font-semibold text-slate-500">
                  Doanh thu sau hoàn tiền
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {formatVnd(metrics.netSalesRevenueVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Gộp: {formatVnd(metrics.grossSalesRevenueVnd)} • Hoàn: {formatVnd(metrics.totalRefundedVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
                <div className="text-xs font-semibold text-emerald-700">
                  Tiền mặt đã thu
                </div>
                <div className="text-xl font-extrabold text-emerald-700 mt-1">
                  {formatVnd(metrics.confirmedNetCashCollectedVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Khách đưa: {formatVnd(metrics.totalGrossCashTenderedVnd)} • Thối:{' '}
                  {formatVnd(metrics.totalCashChangeReturnedVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-blue-200 shadow-2xs">
                <div className="text-xs font-semibold text-blue-700">
                  Chuyển khoản đã nhận
                </div>
                <div className="text-xl font-extrabold text-blue-700 mt-1">
                  {formatVnd(metrics.verifiedBankReceiptsVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Đã thu (tiền mặt + chuyển khoản): {formatVnd(metrics.totalCollectedPaymentsVnd)}
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
                <div className="text-xs font-semibold text-amber-700">
                  Tiền két theo sổ
                </div>
                <div className="text-xl font-extrabold text-amber-700 mt-1">
                  {formatVnd(metrics.currentDrawerExpectedCashVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Thiếu lũy kế: <span className="text-red-600 font-bold">{formatVnd(metrics.totalCashShortageVnd)}</span>{' '}
                  • Thừa: <span className="text-emerald-600 font-bold">{formatVnd(metrics.totalCashOverageVnd)}</span>
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-red-200 shadow-2xs">
                <div className="text-xs font-semibold text-red-700">
                  Khách chưa thanh toán
                </div>
                <div className="text-xl font-extrabold text-red-600 mt-1">
                  {formatVnd(metrics.totalOutstandingBillsVnd)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Bàn đang có khách: {metrics.activeTablesCount}/{metrics.totalTablesCount} • Đơn bếp:{' '}
                  {metrics.openOrdersCount}
                </div>
              </div>
            </div>

            <div className="staff-overview-grid">
              {/* Các khoản cần kiểm tra */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Các khoản cần kiểm tra ({dashboardData.financialExceptions.length})
                </h3>
                {dashboardData.financialExceptions.length === 0 ? (
                  emptyList('Chưa ghi nhận chênh lệch')
                ) : (
                  <div className="space-y-2.5">
                    {exceptionPages.rows.map((ex) => (
                      <div
                        key={ex.id}
                        className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-bold text-amber-950">
                          <span>{displayText(ex.titleVi)}</span>
                          <span className={ex.amountVnd < 0 ? 'text-red-600' : 'text-amber-700'}>
                            {formatVnd(ex.amountVnd)}
                          </span>
                        </div>
                        <p className="text-slate-700">{displayText(ex.detailVi)}</p>
                        <div className="text-[10px] text-slate-400">
                          {new Date(ex.occurredAt).toLocaleString('vi-VN')}
                        </div>
                      </div>
                    ))}
                    <Pagination pagination={exceptionPages} label="cảnh báo" sizes={[3, 6, 12]} />
                  </div>
                )}
              </div>

              {/* Doanh thu theo món ăn */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Các món được gọi nhiều
                </h3>
                <div className="space-y-2.5">
                  {!revenuePages.total && emptyList('Chưa có doanh thu theo món')}
                  {revenuePages.rows.map((item) => (
                    <div
                      key={item.menuItemId}
                      className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{item.nameVi}</div>
                        <div className="text-[11px] text-slate-500">
                          Số phần đã gọi: <strong>{item.quantitySold} phần</strong>
                        </div>
                      </div>
                      <div className="font-extrabold text-amber-700">
                        {formatVnd(item.revenueVnd)}
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination pagination={revenuePages} label="doanh thu theo món" sizes={[3, 6, 12]} />
              </div>

              {/* Hiệu suất & Đối soát theo Nhân viên */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Tiền từng nhân viên đã thu
                </h3>
                <div className="space-y-2.5">
                  {!staffRevenuePages.total && emptyList('Chưa có số liệu theo nhân sự')}
                  {staffRevenuePages.rows.map((emp) => (
                    <div
                      key={emp.userId}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>{emp.fullName}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                          {ROLE_LABELS_VI[emp.roleCode]}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Đã thu tiền mặt:</span>
                        <span className="font-bold text-emerald-700">
                          {formatVnd(emp.cashCollectedVnd)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Chuyển khoản đã nhận:</span>
                        <span className="font-bold text-blue-700">
                          {formatVnd(emp.bankVerifiedVnd)}
                        </span>
                      </div>
                      {emp.declarationMismatchCount > 0 && (
                        <div className="text-red-600 font-semibold text-[11px]">
                          ⚠ Số lần lệch khai báo khách đưa: {emp.declarationMismatchCount} lần
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <Pagination pagination={staffRevenuePages} label="thu tiền theo nhân viên" sizes={[3, 6, 12]} />
              </div>

            {/* Sổ thu chi bất biến (Append-only Financial Ledger) */}
            <div className="staff-ledger-card bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm">
                Sổ thu chi
              </h3>
              <div className="overflow-x-auto">
                <table className="staff-responsive-table w-full text-xs text-left" role="table" aria-label="Sổ thu chi">
                  <thead className="bg-slate-50 text-slate-600 uppercase" role="rowgroup">
                    <tr>
                      <th className="p-2.5">STT</th>
                      <th className="p-2.5">Thời gian</th>
                      <th className="p-2.5">Khoản tiền</th>
                      <th className="p-2.5">Nội dung</th>
                      <th className="p-2.5">Diễn giải</th>
                      <th className="p-2.5 text-right">Số tiền (đ)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboardData.recentLedgerEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-slate-500">
                          Chưa có khoản thu chi nào.
                        </td>
                      </tr>
                    ) : (
                      ledgerPages.rows.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50" role="row">
                          <td data-label="STT" role="cell" className="p-2.5 font-mono font-bold">{(ledgerPages.page - 1) * ledgerPages.pageSize + ledgerPages.rows.indexOf(entry) + 1}</td>
                          <td data-label="Thời gian" role="cell" className="p-2.5 text-slate-500">
                            {displayDate(entry.occurredAt)}<span className="block">{displayTime(entry.occurredAt)}</span>
                          </td>
                          <td data-label="Khoản tiền" role="cell" className="p-2.5 font-semibold">{displayLabel(entry.accountBucket, 'Khoản thu chi')}</td>
                          <td data-label="Nội dung" role="cell" className="p-2.5">{displayLabel(entry.entryType, 'Thu chi khác')}</td>
                          <td data-label="Diễn giải" role="cell" className="staff-cell-wide p-2.5 text-slate-700">{displayText(entry.descriptionVi)}</td>
                          <td
                            data-label="Số tiền" role="cell" className={`staff-cell-wide staff-cell-amount p-2.5 text-right font-extrabold ${
                              entry.amountSignedVnd < 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {entry.amountSignedVnd > 0 ? '+' : ''}
                            {formatVnd(entry.amountSignedVnd)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination pagination={ledgerPages} label="sổ cái" />
            </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 2: SƠ ĐỒ BÀN, PHIÊN PHỤC VỤ & IN MÃ QR (TABLE & QR MANAGEMENT)
           ==================================================================== */}
        {activeSection === 'TABLES' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Danh sách bàn ({tables.length} Bàn)
                </h2>
                <p className="text-xs text-slate-500">
                  Mở mã QR để in hoặc truy cập giao diện gọi món của từng bàn.
                </p>
              </div>

              {isManagerOrOwner && (
                <form onSubmit={handleCreateTable} className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="text"
                    placeholder="Mã bàn (VD: A06)"
                    aria-label="Mã bàn mới" value={newTableCode}
                    onChange={(e) => setNewTableCode(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold w-32"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Khu vực (VD: Sân vườn)"
                    aria-label="Khu vực bàn mới" value={newTableArea}
                    onChange={(e) => setNewTableArea(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 w-44"
                  />
                  <input
                    type="number"
                    min="1"
                    max="30"
                    placeholder="Số ghế"
                    aria-label="Số ghế bàn mới" value={newTableSeats}
                    onChange={(e) => setNewTableSeats(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 w-20"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm bàn
                  </button>
                </form>
              )}
            </div>

            {!tablePages.total && emptyList('Không tìm thấy bàn phù hợp')}
            <div className="staff-table-grid">
              {tablePages.rows.map((t) => {
                const isOccupied = t.status !== 'IDLE';
                const sess = t.activeSession;
                const bill = t.activeBill;

                return (
                  <div
                    key={t.id}
                    className={`bg-white rounded-2xl p-4 border-2 shadow-2xs flex flex-col justify-between space-y-3 ${
                      t.pendingCashDeclaration || t.pendingBankTransfer
                        ? 'border-amber-500 bg-amber-50/20'
                        : isOccupied
                        ? 'border-emerald-500'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-lg font-extrabold text-slate-900">
                            {t.tableNameVi}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t.areaNameVi} • {t.seatCapacity} ghế
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            isOccupied
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {TABLE_STATUS_LABELS_VI[t.status] || t.status}
                        </span>
                      </div>

                      {sess ? (
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-slate-500">Khách vào lúc:</span>
                            <span className="font-bold text-slate-800">{displayTime(sess.openedAt)} · {displayDate(sess.openedAt)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500">Trạng thái:</span>
                            <span className="font-semibold text-amber-700">
                              {SESSION_STATUS_LABELS_VI[sess.status] || sess.status}
                            </span>
                          </div>
                          {bill && (
                            <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                              <span>Tạm tính:</span>
                              <span className="text-amber-700">{formatVnd(bill.balanceDueVnd)}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-400 text-center">
                          Bàn đang trống — Sẵn sàng đón khách mới
                        </div>
                      )}

                      {t.pendingCashDeclaration && (
                        <div className="p-2.5 rounded-xl bg-amber-100 border border-amber-300 text-xs text-amber-950 font-semibold">
                          Khách báo đưa:{' '}
                          <strong>{formatVnd(t.pendingCashDeclaration.declaredCashTenderedVnd)}</strong>{' '}
                          (Thối: {formatVnd(t.pendingCashDeclaration.expectedChangeVnd)})
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      {sess?.status === SESSION_STATUS.PENDING_ACTIVATION && (
                        <button
                          onClick={() => handleActivateSession(sess.id)}
                          disabled={busy}
                          className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                        >
                          Xác nhận khách đã vào bàn
                        </button>
                      )}

                      {bill && bill.balanceDueVnd > 0 && (
                        <button
                          onClick={() => {
                            setActiveSection('PAYMENTS');
                            openStep2CashModal(t);
                          }}
                          className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                        >
                          Thu tiền bàn {t.tableCode} ({formatVnd(bill.balanceDueVnd)})
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          aria-label={`Mở mã QR ${t.tableNameVi}`} onClick={() => setQrModalTable(t)}
                          className="py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          In Mã QR
                        </button>
                        <Link
                          to={`/m/table/${t.tableCode}?k=${t.qrSecretToken}`}
                          target="_blank"
                          className="py-1.5 px-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold text-xs flex items-center justify-center gap-1"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          Mở trang gọi món
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <Pagination pagination={tablePages} label="bàn" />
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 3: THU NGÂN & XÁC NHẬN THANH TOÁN (STEP 2 CASH & VIETQR)
           ==================================================================== */}
        {activeSection === 'PAYMENTS' && (
          <div className="space-y-6">
            <div className={`staff-payment-grid ${selectedBillForCash || selectedTransferForVerify || isManagerOrOwner ? 'has-detail' : ''}`}>
              {/* CỘT TRÁI: DANH SÁCH HÓA ĐƠN ĐANG CHỜ THU TIỀN */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
                <h2 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-amber-600" />
                  Các bàn chưa thanh toán
                </h2>

                {pendingPages.total === 0 ? (
                  emptyList(search ? 'Không tìm thấy hóa đơn phù hợp' : 'Không có hóa đơn chờ thanh toán')
                ) : (
                  <div className="space-y-3">
                    {pendingPages.rows.map((t) => {
                        const bill = t.activeBill;
                        const decl = t.pendingCashDeclaration;
                        const bt = t.pendingBankTransfer;

                        return (
                          <div
                            key={bill.id}
                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="font-extrabold text-slate-900 text-sm">
                                  {t.tableNameVi}
                                </span>
                                <div className="text-xs text-slate-500">
                                  Trạng thái: {BILL_STATUS_LABELS_VI[bill.status]}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-xs text-slate-500">Cần thu</div>
                                <div className="text-base font-extrabold text-amber-700">
                                  {formatVnd(bill.balanceDueVnd)}
                                </div>
                              </div>
                            </div>

                            {decl && (
                              <div className="p-3 rounded-lg bg-amber-100/80 border border-amber-300 text-xs space-y-1">
                                <div className="font-bold text-amber-950">
                                  Khách báo đã đưa tiền mặt
                                </div>
                                <div className="flex justify-between">
                                  <span>Số tiền khách khai báo đưa:</span>
                                  <span className="font-extrabold text-amber-900">
                                    {formatVnd(decl.declaredCashTenderedVnd)}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Tiền thừa dự kiến cần thối:</span>
                                  <span className="font-bold text-emerald-800">
                                    {formatVnd(decl.expectedChangeVnd)}
                                  </span>
                                </div>
                              </div>
                            )}

                            {bt && (
                              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs space-y-1">
                                <div className="font-bold text-blue-950">
                                  Khách thanh toán bằng chuyển khoản
                                </div>
                                <div>
                                  Nội dung CK: <strong>{bt.paymentReference}</strong> • Số tiền:{' '}
                                  <strong>{formatVnd(bt.expectedAmountVnd)}</strong>
                                </div>
                                <div className="text-blue-700 font-semibold">
                                  {BANK_TRANSFER_STATUS_LABELS_VI[bt.status]}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                onClick={() => openStep2CashModal(t)}
                                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                              >
                                Thu tiền mặt
                              </button>

                              {bt && isManagerOrOwner && (
                                <button
                                  onClick={() => {
                                    setSelectedBillForCash(null);
                                    setSelectedBillForRefund(null);
                                    setSelectedTransferForVerify(bt);
                                    setVerifiedBankAmountInput(String(bt.expectedAmountVnd));
                                    setExternalBankTxnIdInput('');
                                  }}
                                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
                                >
                                  Kiểm tra tiền chuyển khoản
                                </button>
                              )}

                              {isManagerOrOwner && (
                                <button
                                  onClick={() => handleApplyBillDiscount(bill)}
                                  className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs"
                                >
                                  Giảm giá
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    <Pagination pagination={pendingPages} label="hóa đơn chờ thu" />
                  </div>
                )}
              </div>

              {/* CỘT PHẢI: FORM BƯỚC 2 XÁC NHẬN THU TIỀN MẶT HOẶC XÁC THỰC VIETQR */}
              <div ref={paymentDetailRef} className="staff-payment-detail space-y-6" hidden={!selectedBillForCash && !selectedTransferForVerify && !isManagerOrOwner}>
                {selectedBillForCash && (
                  <form
                    onSubmit={handleConfirmStaffCash}
                    className="bg-white rounded-2xl p-5 border-2 border-amber-500 shadow-md space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="font-extrabold text-slate-900 text-sm">
                          Xác nhận tiền mặt đã nhận
                        </h3>
                        <p className="text-xs text-slate-500">
                          Bàn {selectedBillForCash.tableCode} • Ngày{' '}
                          {displayDate(selectedBillForCash.bill.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedBillForCash(null)}
                        className="text-xs text-slate-400 hover:text-slate-700"
                      >
                        Đóng
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                      <div>
                        <div className="text-slate-500">Số tiền hóa đơn cần thu:</div>
                        <div className="text-base font-extrabold text-slate-900">
                          {formatVnd(selectedBillForCash.bill.balanceDueVnd)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Khách báo đã đưa:</div>
                        <div className="text-base font-extrabold text-amber-700">
                          {selectedBillForCash.declaration
                            ? formatVnd(selectedBillForCash.declaration.declaredCashTenderedVnd)
                            : 'Khách chưa khai trên máy'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="staff-cashReceivedInput" className="block text-xs font-bold text-slate-700 mb-1">
                          Tiền mặt đã nhận (đ):
                        </label>
                        <input id="staff-cashReceivedInput"
                          type="number"
                          step="1"
                          value={cashReceivedInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCashReceivedInput(val);
                            const num = Math.trunc(Number(val)) || 0;
                            const due = selectedBillForCash.bill.balanceDueVnd;
                            if (num >= due) {
                              setCashChangeInput(String(num - due));
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="staff-cashChangeInput" className="block text-xs font-bold text-slate-700 mb-1">
                          Tiền đã thối cho khách (đ):
                        </label>
                        <input id="staff-cashChangeInput"
                          type="number"
                          step="1"
                          value={cashChangeInput}
                          onChange={(e) => setCashChangeInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                      <span className="font-bold text-emerald-900">
                        Tiền thu vào két:
                      </span>
                      <span className="text-base font-extrabold text-emerald-700">
                        {formatVnd(
                          (Number(cashReceivedInput) || 0) -
                            (Number(cashChangeInput) || 0)
                        )}
                      </span>
                    </div>

                    {/* Tự động phát hiện chênh lệch với khai báo Bước 1 của khách */}
                    {selectedBillForCash.declaration &&
                      Number(cashReceivedInput) !==
                        selectedBillForCash.declaration.declaredCashTenderedVnd && (
                        <div className="p-3.5 rounded-xl bg-red-50 border-2 border-red-300 space-y-2.5 text-xs">
                          <div className="font-extrabold text-red-800 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            Số tiền nhận khác với khách đã báo
                          </div>
                          <p className="text-red-700">
                            Khách khai báo đưa{' '}
                            <strong>
                              {formatVnd(selectedBillForCash.declaration.declaredCashTenderedVnd)}
                            </strong>{' '}
                            nhưng bạn nhập thực nhận{' '}
                            <strong>{formatVnd(Number(cashReceivedInput))}</strong>. Bản
                            khai báo gốc của khách sẽ được giữ nguyên trong lịch sử kiểm toán. Vui
                            lòng chọn lý do giải trình:
                          </p>
                          <select aria-label="Lý do chênh lệch tiền mặt"
                            value={discrepancyReasonCode}
                            onChange={(e) => setDiscrepancyReasonCode(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-red-300 bg-white font-semibold"
                          >
                            {Object.entries(CASH_DISCREPANCY_REASONS).map(([code, label]) => (
                              <option key={code} value={code}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <input aria-label="Giải trình chênh lệch tiền mặt"
                            type="text"
                            placeholder="Nhập giải trình chi tiết (Bắt buộc ít nhất 5 ký tự)..."
                            value={discrepancyExplanation}
                            onChange={(e) => setDiscrepancyExplanation(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-red-300 bg-white"
                            required
                          />
                        </div>
                      )}

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm"
                      >
                        ✓ Xác nhận đã nhận tiền & Hoàn tất hóa đơn
                      </button>
                      {selectedBillForCash.declaration && (
                        <button
                          type="button"
                          onClick={() =>
                            handleRejectCashDeclaration(selectedBillForCash.declaration.id)
                          }
                          disabled={busy}
                          className="px-3 py-2.5 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 font-bold text-xs"
                        >
                          Từ chối (Chưa nhận tiền)
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {/* FORM XÁC THỰC CHUYỂN KHOẢN VIETQR THỦ CÔNG (CHỐNG ẢNH CHỤP MÀN HÌNH GIẢ) */}
                {selectedTransferForVerify && (
                  <form
                    onSubmit={handleVerifyVietQrManual}
                    className="bg-white rounded-2xl p-5 border-2 border-blue-500 shadow-md space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h3 className="font-extrabold text-slate-900 text-sm">
                        Xác nhận tiền chuyển khoản
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSelectedTransferForVerify(null)}
                        className="text-xs text-slate-400"
                      >
                        Đóng
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold">
                      ⚠ CẢNH BÁO BẢO MẬT: Tuyệt đối KHÔNG xác nhận dựa trên ảnh chụp màn hình điện
                      thoại của khách. Chỉ xác nhận sau khi kiểm tra biến động số dư thực tế trên tài
                      khoản ngân hàng của nhà hàng!
                    </div>

                    <div className="text-xs space-y-1 bg-slate-50 p-3 rounded-xl">
                      <div>
                        Nội dung yêu cầu: <strong>{selectedTransferForVerify.paymentReference}</strong>
                      </div>
                      <div>
                        Số tiền cần thu: <strong>{formatVnd(selectedTransferForVerify.expectedAmountVnd)}</strong>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="staff-verifiedBankAmountInput" className="block text-xs font-bold text-slate-700 mb-1">
                          Tiền đã vào tài khoản (đ):
                        </label>
                        <input id="staff-verifiedBankAmountInput"
                          type="number"
                          value={verifiedBankAmountInput}
                          onChange={(e) => setVerifiedBankAmountInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm"
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="staff-externalBankTxnIdInput" className="block text-xs font-bold text-slate-700 mb-1">
                          Mã giao dịch ngân hàng:
                        </label>
                        <input id="staff-externalBankTxnIdInput"
                          type="text"
                          value={externalBankTxnIdInput}
                          onChange={(e) => setExternalBankTxnIdInput(e.target.value)}
                          placeholder="VD: FT263289102"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                          required
                        />
                      </div>
                    </div>

                    {Math.trunc(Number(verifiedBankAmountInput)) >
                      selectedTransferForVerify.expectedAmountVnd && (
                      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1.5">
                        <div className="font-bold text-blue-900">
                          Khách chuyển khoản thừa{' '}
                          {formatVnd(
                            Math.trunc(Number(verifiedBankAmountInput)) -
                              selectedTransferForVerify.expectedAmountVnd
                          )}
                          . Chọn phương thức xử lý tiền thừa:
                        </div>
                        <select aria-label="Cách xử lý khoản thanh toán thừa"
                          value={overpaymentResolution}
                          onChange={(e) => setOverpaymentResolution(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-blue-300 bg-white font-semibold"
                        >
                          <option value="RETURN_CASH_FROM_DRAWER">
                            Trả lại tiền thừa bằng tiền mặt từ két (Tự động trừ két tiền ca này)
                          </option>
                          <option value="KEEP_AS_TIP_OR_CREDIT">
                            Ghi nhận tiền Tip / Chờ Chủ quán hoàn chuyển khoản sau
                          </option>
                        </select>
                      </div>
                    )}

                    <input aria-label="Ghi chú xác minh chuyển khoản"
                      type="text"
                      placeholder="Ghi chú đối chiếu ngân hàng..."
                      value={bankVerifyNoteInput}
                      onChange={(e) => setBankVerifyNoteInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
                      >
                        ✓ Xác nhận tiền đã vào tài khoản nhà hàng
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectBankTransfer(selectedTransferForVerify.id)}
                        disabled={busy}
                        className="px-3 py-2.5 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 font-bold text-xs"
                      >
                        Từ chối (Chưa nhận tiền)
                      </button>
                    </div>
                  </form>
                )}

                {/* LỊCH SỬ XÁC NHẬN THU TIỀN & HOÀN TIỀN */}
                {isManagerOrOwner && dashboardData && (
                  <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                    <h3 className="font-extrabold text-slate-900 text-sm">
                      Hóa đơn đã thanh toán
                    </h3>
                    {!activeShift && <p className="text-xs text-slate-600">Cần mở ca trước khi hoàn tiền. <button type="button" className="text-teal-700 underline" onClick={() => setActiveSection('SHIFTS')}>Đến phần mở ca</button></p>}
                    {settledPages.total === 0 ? (
                      <p className="text-xs text-slate-500">Chưa có hóa đơn đã thanh toán.</p>
                    ) : (
                      <div className="space-y-2">
                        {settledPages.rows.map((b) => (
                          <div
                            key={b.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">
                                Bàn {b.tableCode} · {displayDate(b.createdAt)} lúc {displayTime(b.createdAt)}<span className="block">Đã thu: {formatVnd(b.paidAmountVnd)}</span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Trạng thái: {BILL_STATUS_LABELS_VI[b.status]}
                                {b.refundedAmountVnd > 0 &&
                                  ` • Đã hoàn: ${formatVnd(b.refundedAmountVnd)}`}
                              </div>
                            </div>
                            {b.paidAmountVnd > (b.refundedAmountVnd || 0) && (
                              <button disabled={busy || !activeShift}
                                onClick={() => {
                                  setSelectedBillForCash(null);
                                  setSelectedTransferForVerify(null);
                                  setSelectedBillForRefund(b);
                                  setRefundReasonInput('');
                                  setRefundChannelInput('CASH');
                                  setRefundRequestKey(crypto.randomUUID());
                                  setRefundAmountInput(
                                    String(b.paidAmountVnd - (b.refundedAmountVnd || 0))
                                  );
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold"
                              >
                                Hoàn tiền
                              </button>
                            )}
                          </div>
                        ))}
                        <Pagination pagination={settledPages} label="hóa đơn đã thanh toán" />
                      </div>
                    )}

                    {selectedBillForRefund && (
                      <form
                        onSubmit={handleIssueRefund}
                        className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-2.5 text-xs mt-3"
                      >
                        <div className="font-bold text-red-900">
                          Hoàn tiền bàn {selectedBillForRefund.tableCode}<span className="block font-normal">{displayDate(selectedBillForRefund.createdAt)} lúc {displayTime(selectedBillForRefund.createdAt)}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input aria-label="Số tiền hoàn"
                            type="number" min="1" step="1" max={selectedBillForRefund.paidAmountVnd - (selectedBillForRefund.refundedAmountVnd || 0)}
                            value={refundAmountInput}
                            onChange={(e) => setRefundAmountInput(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 bg-white font-bold"
                            placeholder="Số tiền hoàn"
                            required
                          />
                          <select aria-label="Phương thức hoàn tiền"
                            value={refundChannelInput}
                            onChange={(e) => setRefundChannelInput(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-300 bg-white font-semibold"
                          >
                            <option value="CASH">Chi tiền mặt tại két ca hiện tại</option>
                            <option value="VIETQR">Chuyển khoản hoàn tiền</option>
                          </select>
                        </div>
                        <input aria-label="Lý do hoàn tiền"
                          type="text" minLength={5}
                          value={refundReasonInput}
                          onChange={(e) => setRefundReasonInput(e.target.value)}
                          placeholder="Nhập lý do hoàn tiền (Bắt buộc)..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-red-300 bg-white"
                          required
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit" disabled={busy}
                            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold"
                          >
                            Xác nhận hoàn tiền
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedBillForRefund(null)}
                            className="px-3 py-1.5 rounded-lg bg-white text-slate-600"
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 4: MÀN HÌNH BẾP CHẾ BIẾN (KITCHEN DISPLAY SYSTEM - KDS)
           ==================================================================== */}
        {activeSection === 'KITCHEN' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Tiến độ chế biến
                </h2>
                <p className="text-xs text-slate-500">
                  Xem món khách gọi, ghi chú và cập nhật món đang làm.
                </p>
              </div>
            </div>

            {!orderPages.total && emptyList('Chưa có đơn bếp phù hợp')}
            <div className="staff-order-grid">
              {orderPages.rows.map((ord) => (
                <div
                  key={ord.id}
                  className={`bg-white rounded-2xl p-4 border-2 shadow-2xs flex flex-col justify-between space-y-3 ${
                    ord.status === ORDER_STATUS.SUBMITTED
                      ? 'border-red-500'
                      : ord.status === ORDER_STATUS.PREPARING
                      ? 'border-amber-500'
                      : ord.status === ORDER_STATUS.READY
                      ? 'border-emerald-500'
                      : 'border-slate-200 opacity-75'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div>
                        <span className="text-base font-extrabold text-slate-900">
                          Bàn {ord.tableCode}
                        </span>
                        <span className="ml-2 text-xs font-bold text-amber-700">
                          Lần gọi {ord.batchNumber} · {displayDate(ord.submittedAt)}
                        </span>
                        <div className="text-[11px] text-slate-400">
                          Gửi lúc {new Date(ord.submittedAt).toLocaleTimeString('vi-VN')}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
                        {ORDER_STATUS_LABELS_VI[ord.status]}
                      </span>
                    </div>

                    {ord.noteVi && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                        Ghi chú bàn: {displayText(ord.noteVi)}
                      </div>
                    )}

                    <div className="space-y-2">
                      {ord.items.map((item) => (
                        <div
                          key={item.id}
                          className="p-2 rounded-xl bg-slate-50 border border-slate-100 flex items-start justify-between gap-2 text-xs"
                        >
                          <div>
                            <div
                              className={`font-bold ${
                                item.status === ORDER_STATUS.CANCELLED
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900'
                              }`}
                            >
                              {item.quantity}x {item.itemNameViSnapshot}
                            </div>
                            {item.specialNoteVi && (
                              <div className="text-[11px] text-amber-700 font-medium">
                                Lưu ý: {item.specialNoteVi}
                              </div>
                            )}
                          </div>
                          {item.status !== ORDER_STATUS.CANCELLED &&
                            ord.status !== ORDER_STATUS.SERVED && (
                              <button
                                onClick={() =>
                                  handleCancelOrderItem(item.id, item.itemNameViSnapshot, true)
                                }
                                className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold shrink-0"
                                title="Báo hết món này và tự động trừ khỏi hóa đơn khách"
                              >
                                Báo hết món
                              </button>
                            )}
                        </div>
                      ))}
                    </div>

                  </div>

                  {/* Nút chuyển trạng thái nhanh cho Bếp & Phục vụ */}
                  {ord.status !== ORDER_STATUS.CANCELLED && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                      {ord.status === ORDER_STATUS.SUBMITTED && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.ACCEPTED)}
                          className="flex-1 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs"
                        >
                          Bếp nhận đơn
                        </button>
                      )}
                      {[ORDER_STATUS.SUBMITTED, ORDER_STATUS.ACCEPTED].includes(ord.status) && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.PREPARING)}
                          className="flex-1 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs"
                        >
                          Bắt đầu chế biến
                        </button>
                      )}
                      {ord.status === ORDER_STATUS.PREPARING && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.READY)}
                          className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs"
                        >
                          ✓ Món đã xong (Chờ bưng)
                        </button>
                      )}
                      {ord.status === ORDER_STATUS.READY && (
                        <button
                          onClick={() => handleOrderStatusChange(ord.id, ORDER_STATUS.SERVED)}
                          className="flex-1 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs"
                        >
                          Đã phục vụ lên bàn
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <Pagination pagination={orderPages} label="đơn bếp" />
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 5: QUẢN LÝ THỰC ĐƠN & TÌNH TRẠNG MÓN (MENU AVAILABILITY)
           ==================================================================== */}
        {activeSection === 'MENU' && (
          <div className={`staff-menu-grid ${isManagerOrOwner ? 'has-editor' : ''}`}>
            <div className="staff-menu-list bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
              <h2 className="font-extrabold text-slate-900 text-sm">
                Danh sách món ({menuAdmin.items.length} món)
              </h2>

              <div className="space-y-2.5">
                {!menuPages.total && emptyList('Không tìm thấy món phù hợp')}
                {menuPages.rows.map((item) => (
                  <div
                    key={item.id}
                    className="staff-menu-row p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={item.imageUrl}
                        alt={item.nameVi}
                        className="w-12 h-12 rounded-lg object-cover bg-slate-200"
                      />
                      <div>
                        <div className="font-bold text-slate-900 text-xs">
                          {item.nameVi}{' '}

                        </div>
                        <div className="text-xs font-extrabold text-amber-700">
                          {formatVnd(item.priceVnd)}
                        </div>
                      </div>
                    </div>

                    <div className="staff-menu-status">
                      {[
                        MENU_AVAILABILITY.AVAILABLE,
                        MENU_AVAILABILITY.TEMP_UNAVAILABLE,
                        MENU_AVAILABILITY.DISCONTINUED,
                      ].map((st) => (
                        <button
                          key={st}
                          onClick={() => handleToggleMenuAvailability(item.id, st)}
                          disabled={busy || item.availabilityStatus === st}
                          aria-pressed={item.availabilityStatus === st}
                          aria-label={`${MENU_AVAILABILITY_LABELS_VI[st]} — ${item.nameVi}`}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                            item.availabilityStatus === st
                              ? st === MENU_AVAILABILITY.AVAILABLE
                                ? 'bg-emerald-600 text-white'
                                : st === MENU_AVAILABILITY.TEMP_UNAVAILABLE
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {MENU_AVAILABILITY_LABELS_VI[st]}
                        </button>
                      ))}
                    </div>

                  </div>
                ))}
              </div>
              <Pagination pagination={menuPages} label="thực đơn" />
            </div>

            {isManagerOrOwner && (
              <form
                onSubmit={handleCreateMenuItem}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3 h-fit"
              >
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-amber-600" />
                  Thêm món
                </h3>
                <div>
                  <label htmlFor="staff-newMenuName" className="block text-xs font-bold text-slate-700 mb-1">Tên món ăn:</label>
                  <input id="staff-newMenuName"
                    type="text"
                    value={newMenuName}
                    onChange={(e) => setNewMenuName(e.target.value)}
                    placeholder="VD: Bò Lúc Lắc Khoai Tây"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="staff-newMenuCategory" className="block text-xs font-bold text-slate-700 mb-1">Danh mục:</label>
                  <select id="staff-newMenuCategory"
                    value={newMenuCategory}
                    onChange={(e) => setNewMenuCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  >
                    {menuAdmin.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameVi}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="staff-newMenuPrice" className="block text-xs font-bold text-slate-700 mb-1">
                    Giá bán (đ):
                  </label>
                  <input id="staff-newMenuPrice"
                    type="number"
                    step="1"
                    value={newMenuPrice}
                    onChange={(e) => setNewMenuPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="staff-newMenuDesc" className="block text-xs font-bold text-slate-700 mb-1">Mô tả món:</label>
                  <textarea id="staff-newMenuDesc"
                    rows={3}
                    value={newMenuDesc}
                    onChange={(e) => setNewMenuDesc(e.target.value)}
                    placeholder="Mô tả thành phần, hương vị..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
                >
                  Thêm món mới
                </button>
              </form>
            )}
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 6: QUẢN LÝ CA & BƯỚC 3 ĐỐI SOÁT KÉT TIỀN CUỐI CA (SHIFT RECONCILIATION)
           ==================================================================== */}
        {activeSection === 'SHIFTS' && (
          <div className={activeShift ? 'space-y-6' : 'staff-shift-page'}>
            {activeShift ? (
              <div className="staff-two-columns">
                {/* Cột trái: Công thức tính Số dư tiền mặt lý thuyết & Phiếu thu/chi két */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="font-extrabold text-slate-900 text-sm">
                        Đang làm: {shiftName(activeShift)}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Ngày làm việc: {displayDate(activeShift.operatingDate)} · Mở lúc {displayTime(activeShift.openedAt)}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                      {SHIFT_STATUS_LABELS_VI[activeShift.status]}
                    </span>
                  </div>

                  {/* Bảng công thức đối soát chuẩn */}
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 text-xs">
                    <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                      Các khoản thu chi trong ca
                    </div>
                    <div className="flex justify-between">
                      <span>Tiền đầu ca:</span>
                      <span className="font-bold">{formatVnd(activeShift.openingCashBalanceVnd)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Tiền mặt đã thu:</span>
                      <span className="font-bold">
                        +{formatVnd(activeShift.confirmedNetCashCollectionsVnd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Các khoản thu khác:</span>
                      <span className="font-bold">+{formatVnd(activeShift.otherCashInflowsVnd)}</span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>Tiền đã hoàn cho khách:</span>
                      <span className="font-bold">-{formatVnd(activeShift.cashRefundsVnd)}</span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>Các khoản chi:</span>
                      <span className="font-bold">
                        -{formatVnd(activeShift.authorizedCashExpensesVnd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-red-600">
                      <span>Tiền rút khỏi két:</span>
                      <span className="font-bold">-{formatVnd(activeShift.cashTransfersOutVnd)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-300 text-sm font-extrabold text-amber-800">
                      <span>Tiền két theo sổ:</span>
                      <span>{formatVnd(activeShift.expectedClosingCashVnd)}</span>
                    </div>
                  </div>

                  {/* Ghi nhận thu/chi tiền mặt trong ca (Manager/Owner) */}
                  {isManagerOrOwner && (
                    <form
                      onSubmit={handleRecordCashMovement}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
                    >
                      <div className="font-bold text-slate-800">
                        Ghi khoản thu chi khác
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select aria-label="Loại thu chi tiền mặt"
                          value={movementTypeInput}
                          onChange={(e) => setMovementTypeInput(e.target.value)}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value={CASH_MOVEMENT_TYPE.CASH_EXPENSE}>
                            (-) Chi phí tiền mặt được duyệt
                          </option>
                          <option value={CASH_MOVEMENT_TYPE.CASH_INFLOW_OTHER}>
                            (+) Nạp thêm tiền lẻ vào két
                          </option>
                          <option value={CASH_MOVEMENT_TYPE.CASH_TRANSFER_OUT}>
                            (-) Rút tiền khỏi két nộp về quỹ
                          </option>
                        </select>
                        <input aria-label="Số tiền thu chi"
                          type="number"
                          step="1"
                          placeholder="Số tiền (đ)"
                          value={movementAmountInput}
                          onChange={(e) => setMovementAmountInput(e.target.value)}
                          className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold"
                          required
                        />
                      </div>
                      <input aria-label="Lý do thu chi"
                        type="text"
                        placeholder="Lý do thu/chi (VD: Mua đá viên, rau thơm...)"
                        value={movementReasonInput}
                        onChange={(e) => setMovementReasonInput(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                        required
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-lg bg-slate-800 text-white font-bold"
                      >
                        Lưu khoản thu chi
                      </button>
                    </form>
                  )}
                </div>

                {/* Cột phải: BƯỚC 3 ĐỐI SOÁT KÉT TIỀN CUỐI CA */}
                <form
                  onSubmit={handleReconcileShift}
                  className="bg-white rounded-2xl p-5 border-2 border-amber-500 shadow-2xs space-y-4"
                >
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-sm">
                      Kiểm tiền cuối ca
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Nhập tổng tiền mặt thực đếm trong ngăn kéo để hệ thống tự động tính chênh lệch
                      và khóa sổ ca.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="staff-actualCountedCashInput" className="block text-xs font-bold text-slate-700 mb-1">
                      Tiền mặt đếm được (đ):
                    </label>
                    <input id="staff-actualCountedCashInput"
                      type="number"
                      step="1"
                      value={actualCountedCashInput}
                      onChange={(e) => setActualCountedCashInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-extrabold text-base"
                      required
                    />
                  </div>

                  {/* Preview chênh lệch trực tiếp */}
                  {(() => {
                    if (!actualCountedCashInput.trim()) return <p className="text-xs text-slate-500">Nhập số tiền bạn đã đếm để so với sổ.</p>;
                    const counted = Math.trunc(Number(actualCountedCashInput)) || 0;
                    const expected = activeShift.expectedClosingCashVnd;
                    const diff = counted - expected;
                    return (
                      <div
                        className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                          diff === 0
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-red-50 border-red-300 text-red-900'
                        }`}
                      >
                        <div className="flex justify-between">
                          <span>Tiền két theo sổ:</span>
                          <span className="font-bold">{formatVnd(expected)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tiền đã đếm:</span>
                          <span className="font-bold">{formatVnd(counted)}</span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-current/20 text-sm font-extrabold">
                          <span>Chênh lệch:</span>
                          <span>
                            {diff > 0 ? '+' : ''}
                            {formatVnd(diff)}{' '}
                            {diff === 0 ? '(Khớp tiền)' : diff < 0 ? '(Thiếu tiền)' : '(Thừa tiền)'}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label htmlFor="staff-cashierReconExplanation" className="block text-xs font-bold text-slate-700 mb-1">
                      Ghi chú kiểm tiền (cần ghi rõ nếu có chênh lệch)
                    </label>
                    <textarea id="staff-cashierReconExplanation"
                      rows={2}
                      value={cashierReconExplanation}
                      onChange={(e) => setCashierReconExplanation(e.target.value)}
                      placeholder="Nhập ghi chú bàn giao hoặc giải trình nguyên nhân lệch két..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  {isManagerOrOwner && (
                    <div>
                      <label htmlFor="staff-managerReconNote" className="block text-xs font-bold text-slate-700 mb-1">
                        Nhận xét của quản lý
                      </label>
                      <input id="staff-managerReconNote"
                        type="text"
                        value={managerReconNote}
                        onChange={(e) => setManagerReconNote(e.target.value)}
                        placeholder="Ghi chú xác nhận của quản lý..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-sm shadow-md"
                  >
                    Chốt ca
                  </button>
                </form>
              </div>
            ) : (
              /* FORM MỞ CA LÀM VIỆC MỚI */
              <form
                onSubmit={handleOpenNewShift}
                className="bg-white rounded-2xl p-6 border border-slate-200 staff-open-shift space-y-4"
              >
                <h2 className="font-extrabold text-slate-900 text-base">
                  Mở ca làm việc
                </h2>
                <div>
                  <label htmlFor="staff-newShiftName" className="block text-xs font-bold text-slate-700 mb-1">Tên ca làm việc:</label>
                  <input id="staff-newShiftName"
                    type="text"
                    placeholder="Ví dụ: Ca sáng" value={newShiftName}
                    onChange={(e) => setNewShiftName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="staff-newShiftOpeningCash" className="block text-xs font-bold text-slate-700 mb-1">
                    Tiền mặt đầu ca (đ):
                  </label>
                  <input id="staff-newShiftOpeningCash"
                    type="number"
                    step="1"
                    placeholder="Nhập tiền mặt có trong két" min="0" value={newShiftOpeningCash}
                    onChange={(e) => setNewShiftOpeningCash(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                >
                  Mở ca
                </button>
              </form>
            )}

            {/* Lịch sử các ca làm việc & biên bản đối soát */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm">
                Các ca đã làm
              </h3>
              <div className="space-y-3">
                {!shiftPages.total && emptyList('Chưa có ca làm việc phù hợp')}
                {shiftPages.rows.map((sh) => (
                  <div
                    key={sh.id}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                        <span>
                          {shiftName(sh)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-100 text-amber-900">
                          {SHIFT_STATUS_LABELS_VI[sh.status]}
                        </span>
                      </div>
                      <p className="text-slate-500">{displayDate(sh.operatingDate)} · {displayTime(sh.openedAt)}{sh.closedAt ? ` – ${displayTime(sh.closedAt)}` : ' · Chưa kết thúc'}</p>
                      <dl className="staff-shift-details">
                        <div><dt>Thu ngân</dt><dd>{sh.responsibleCashierName}</dd></div>
                        <div><dt>Tiền đầu ca</dt><dd>{formatVnd(sh.openingCashBalanceVnd)}</dd></div>
                        <div><dt>Đã thu tiền mặt</dt><dd>{formatVnd(sh.confirmedNetCashCollectionsVnd)}</dd></div>
                        <div><dt>Đã hoàn tiền mặt</dt><dd>{formatVnd(sh.cashRefundsVnd)}</dd></div>
                        <div><dt>Tiền két theo sổ</dt><dd>{formatVnd(sh.expectedClosingCashVnd)}</dd></div>
                      </dl>
                      {sh.actualCountedCashVnd !== null && (
                        <div className="font-bold">
                          Thực đếm: {formatVnd(sh.actualCountedCashVnd)} • Chênh lệch:{' '}
                          <span
                            className={
                              sh.cashDiscrepancyVnd < 0
                                ? 'text-red-600'
                                : sh.cashDiscrepancyVnd > 0
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {formatVnd(sh.cashDiscrepancyVnd)}
                          </span>
                          {sh.cashierNote && <p className="font-normal text-slate-600">Ghi chú: {displayText(sh.cashierNote)}</p>}
                        </div>
                      )}
                    </div>

                    {sh.status === SHIFT_STATUS.PENDING_MANAGER_APPROVAL && isManagerOrOwner && (
                      <form className="w-full space-y-2 border-t border-slate-200 pt-3"
                        onSubmit={(event) => { event.preventDefault(); handleApproveShiftDiscrepancy(sh.id); }}>
                        <label htmlFor={`shift-approval-${sh.id}`} className="block font-semibold text-slate-700">
                          Nhận xét của quản lý — {shiftName(sh)}, {displayDate(sh.operatingDate)}
                        </label>
                        <textarea id={`shift-approval-${sh.id}`} rows={2} required minLength={5}
                          value={shiftApprovalNotes[sh.id] || ''}
                          onChange={(event) => setShiftApprovalNotes((current) => ({ ...current, [sh.id]: event.target.value }))}
                          placeholder="Ghi nhận kết quả kiểm tra và lý do đồng ý khóa sổ ca…"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                        <button type="submit" disabled={busy || (shiftApprovalNotes[sh.id] || '').trim().length < 5}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold">
                          Duyệt và chốt ca
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
              <Pagination pagination={shiftPages} label="lịch sử ca" />
            </div>
          </div>
        )}

        {/* ====================================================================
            PHÂN HỆ 7: NHẬT KÝ KIỂM TOÁN AUDIT, NHÂN SỰ & NGÂN HÀNG VIETQR
           ==================================================================== */}
        {activeSection === 'ADMIN' && isManagerOrOwner && (
          <div className="space-y-6">
            <div className={`staff-admin-grid ${user.roleCode === ROLES.OWNER ? 'is-owner' : 'is-manager'}`}>
              {/* Cấu hình tài khoản ngân hàng nhận VietQR (Owner-only) */}
              {user.roleCode === ROLES.OWNER ? (
              <form
                onSubmit={handleUpdateBankAccount}
                className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-amber-600" />
                    Tài khoản nhận thanh toán
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-red-100 text-red-800 font-bold flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Chỉ chủ nhà hàng
                  </span>
                </div>

                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  Đang áp dụng: <strong>{settingsData.activeBankConfig?.bankShortName || 'Chưa cấu hình'}</strong> •
                  STK: <strong>{settingsData.activeBankConfig?.accountNumber}</strong> • Chủ TK:{' '}
                  <strong>{settingsData.activeBankConfig?.accountHolderName}</strong>
                </div>

                <div>
                  <label htmlFor="staff-bankBinInput" className="block text-xs font-bold text-slate-700 mb-1">
                    Ngân hàng:
                  </label>
                  <select id="staff-bankBinInput"
                    value={bankBinInput}
                    onChange={(e) => setBankBinInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  >
                    {settingsData.supportedBanks.map((b) => (
                      <option key={b.bin} value={b.bin}>
                        {b.shortName} — {b.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="staff-bankAccNumberInput" className="block text-xs font-bold text-slate-700 mb-1">
                      Số tài khoản nhận tiền:
                    </label>
                    <input id="staff-bankAccNumberInput"
                      type="text"
                      value={bankAccNumberInput}
                      onChange={(e) => setBankAccNumberInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="staff-bankHolderInput" className="block text-xs font-bold text-slate-700 mb-1">
                      Tên chủ tài khoản (không dấu):
                    </label>
                    <input id="staff-bankHolderInput"
                      type="text"
                      value={bankHolderInput}
                      onChange={(e) => setBankHolderInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold uppercase"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="staff-ownerPasswordInput" className="block text-xs font-bold text-slate-700 mb-1">
                    Xác nhận mật khẩu chủ nhà hàng:
                  </label>
                  <input id="staff-ownerPasswordInput"
                    type="password"
                    value={ownerPasswordInput}
                    onChange={(e) => setOwnerPasswordInput(e.target.value)}
                    placeholder="Nhập mật khẩu chủ nhà hàng"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
                >
                  Lưu tài khoản ngân hàng
                </button>
              </form>
              ) : <div className="staff-bank-summary bg-white rounded-2xl p-5 border border-slate-200 space-y-3"><Building2 size={22} /><h3>Tài khoản nhận thanh toán</h3>{settingsData.activeBankConfig ? <><strong>{settingsData.activeBankConfig.bankShortName} · {settingsData.activeBankConfig.accountNumber}</strong><p>{settingsData.activeBankConfig.accountHolderName}</p></> : <p>Chưa cấu hình tài khoản nhận thanh toán.</p>}<div className="staff-permission-note"><Lock size={15} />Chủ nhà hàng quản lý thông tin ngân hàng.</div></div>}

              {/* Danh sách nhân sự & Trạng thái kết nối Supabase / Windows Server */}
              <div className="staff-admin-secondary">
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-2.5">
                  <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-amber-600" />
                    Nhân viên và quyền truy cập ({employees.length})
                  </h3>
                  <div className="space-y-2">
                    {!employeePages.total && emptyList('Không tìm thấy nhân sự phù hợp')}
                    {employeePages.rows.map((emp) => (
                      <div
                        key={emp.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{emp.fullName}</span>{' '}
                          <span className="text-slate-500">({emp.username})</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[11px]">
                          {ROLE_LABELS_VI[emp.roleCode]}
                        </span>
                      </div>
                    ))}
                  </div>
                  <Pagination pagination={employeePages} label="nhân sự" />
                </div>

                {healthInfo && (
                  <form
                    onSubmit={handleSaveAndConnectSupabase}
                    className="bg-white rounded-2xl p-5 border-2 border-emerald-500 shadow-2xs text-xs space-y-3"
                  >
                    <div className="font-extrabold text-slate-900 text-sm flex items-center justify-between">
                      <span>Kết nối cơ sở dữ liệu</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          healthInfo.supabaseConnected
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {healthInfo.supabaseConnected ? 'ĐÃ KẾT NỐI' : 'CHƯA KẾT NỐI'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <div>
                        Hệ điều hành máy chủ: <strong>{healthInfo.osPlatform}</strong>
                      </div>
                      <div>
                        Trạng thái hiện tại: <strong>{healthInfo.supabaseConnected ? 'Kết nối PostgreSQL đang hoạt động.' : healthInfo.supabaseStatusMessage}</strong>
                      </div>
                      {supabaseTestStatus?.maskedUrl && (
                        <div>
                          URL đang dùng: <code className="text-[11px]">{supabaseTestStatus.maskedUrl}</code>
                        </div>
                      )}
                    </div>

                    {user.roleCode === ROLES.OWNER && (
                      <details className="staff-connection-options">
                        <summary>Cấu hình kết nối</summary>
                        <div>
                          <label htmlFor="staff-supabaseDbUrlInput" className="block font-bold text-slate-700 mb-1">
                            Địa chỉ kết nối:
                          </label>
                          <input id="staff-supabaseDbUrlInput"
                            type="text"
                            value={supabaseDbUrlInput}
                            onChange={(e) => setSupabaseDbUrlInput(e.target.value)}
                            placeholder="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-[11px]"
                            required
                          />
                        </div>
                        <div>
                          <label htmlFor="staff-supabaseDirectUrlInput" className="block font-bold text-slate-700 mb-1">
                            Địa chỉ kết nối trực tiếp (nếu có):
                          </label>
                          <input id="staff-supabaseDirectUrlInput"
                            type="text"
                            value={supabaseDirectUrlInput}
                            onChange={(e) => setSupabaseDirectUrlInput(e.target.value)}
                            placeholder="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-[11px]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                        >
                          Lưu cấu hình & kết nối
                        </button>
                      </details>
                    )}
                  </form>
                )}
              </div>
            </div>

            {/* Nhật ký kiểm toán bất biến (Immutable Audit Logs) */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
              <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-amber-600" />
                Hoạt động gần đây ( {auditLogs.length} sự kiện gần nhất)
              </h3>
              <div className="overflow-x-auto">
                <table className="staff-responsive-table w-full text-xs text-left" role="table" aria-label="Hoạt động gần đây">
                  <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0" role="rowgroup">
                    <tr>
                      <th className="p-2.5">Thời gian</th>
                      <th className="p-2.5">Hoạt động</th>
                      <th className="p-2.5">Đối tượng</th>
                      <th className="p-2.5">Vai trò thực hiện</th>
                      <th className="p-2.5">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!auditPages.total && <tr><td colSpan={5}>{emptyList('Chưa có hoạt động phù hợp')}</td></tr>}
                    {auditPages.rows.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50" role="row">
                        <td data-label="Thời gian" role="cell" className="p-2.5 text-slate-500">
                          {displayDate(log.occurredAt)}<span className="block">{displayTime(log.occurredAt)}</span>
                        </td>
                        <td data-label="Hoạt động" role="cell" className="p-2.5 font-bold text-slate-900">
                          {displayLabel(log.actionCode)}
                        </td>
                        <td data-label="Đối tượng" role="cell" className="p-2.5">
                          {displayLabel(log.entityType, 'Nhà hàng')}
                        </td>
                        <td data-label="Vai trò" role="cell" className="p-2.5 font-semibold">
                          {ROLE_LABELS_VI[log.actorRole] || 'Khách hoặc hệ thống'}
                        </td>
                        <td data-label="Ghi chú" role="cell" className="staff-cell-wide p-2.5 text-slate-600 staff-audit-detail">
                          <p>{displayText(log.reasonVi) || 'Đã ghi nhận hoạt động.'}</p><dl className="staff-audit-values">{auditDetails(log).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination pagination={auditPages} label="nhật ký hoạt động" />
            </div>
          </div>
        )}
      </div>

      {/* Modal In mã QR */}
      {qrModalTable && (
        <dialog ref={qrDialogRef} className="staff-qr-dialog" aria-labelledby="staff-qr-title" onClose={() => setQrModalTable(null)} onClick={(event) => { if (event.target === event.currentTarget) { const bounds = event.currentTarget.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeQrModal(); } }}>
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
              Mã QR gọi món
            </div>
            <h3 id="staff-qr-title" className="text-2xl font-extrabold text-slate-900">
              {qrModalTable.tableNameVi}
            </h3>
            <p className="text-xs text-slate-500">{qrModalTable.areaNameVi}</p>
            <img
              src={qrModalTable.qrDataUrl}
              alt={qrModalTable.tableCode}
              className="w-56 h-56 mx-auto border-2 border-slate-200 rounded-2xl p-2"
            />
            <div className="text-[11px] text-slate-500 break-all bg-slate-50 p-2 rounded-lg font-mono">
              Quét mã để xem thực đơn và gọi món.
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
              >
                In mã QR
              </button>
              {isManagerOrOwner && (
                <button
                  onClick={() => handleRegenerateQrToken(qrModalTable.id)}
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-white font-bold text-xs"
                >
                  Tạo lại mã QR
                </button>
              )}
              <button
                onClick={closeQrModal}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs"
              >
                Đóng
              </button>
            </div>
          </div>
        </dialog>
      )}
    </StaffWorkspace>
  );
}
