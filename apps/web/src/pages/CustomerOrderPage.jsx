// ============================================================================
// CUSTOMER MOBILE QR ORDERING & CHECKOUT PAGE (100% TIẾNG VIỆT)
// Bao gồm:
//  - Định danh bàn qua mã QR & cô lập phiên bàn (TableSession)
//  - Duyệt thực đơn theo danh mục, trạng thái Đang bán / Tạm hết hàng
//  - Giỏ hàng, ghi chú món, chống bấm đúp (Idempotency Key)
//  - Theo dõi trạng thái bếp chế biến theo thời gian thực (Socket.IO)
//  - Gọi thêm món vào cùng phiên bàn & Mở khóa hóa đơn khi cần gọi thêm
//  - BƯỚC 1: Khai báo tiền mặt khách đưa & tính tiền thừa dự kiến
//  - Thanh toán chuyển khoản VietQR động & trạng thái chờ xác thực
// ============================================================================

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { displayDate, displayTime, displayText } from '../utils/display.js';
import { BrandMark } from '../components/PublicHeader.jsx';
import {
  Utensils,
  ShoppingCart,
  Receipt,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  Minus,
  Banknote,
  QrCode,
  RefreshCw,
  Unlock,
  ChefHat,
  ShieldCheck,
  Search,
  ArrowRight,
  X,
  Copy,
  LoaderCircle,
  Maximize2,
  Trash2,
} from 'lucide-react';
import {
  formatVnd,
  getSuggestedCashAmounts,
  MENU_AVAILABILITY,
  MENU_AVAILABILITY_LABELS_VI,
  ORDER_STATUS,
  ORDER_STATUS_LABELS_VI,
  BILL_STATUS,
  BILL_STATUS_LABELS_VI,
  SESSION_STATUS,
  SESSION_STATUS_LABELS_VI,
  CASH_DECLARATION_STATUS,
  CASH_DECLARATION_STATUS_LABELS_VI,
  BANK_TRANSFER_STATUS,
  BANK_TRANSFER_STATUS_LABELS_VI,
} from '@qr-restaurant/shared';
import { apiRequest, getSocket } from '../api/client.js';

// The order API accepts 1–50 units per menu item in one order.
const MAX_ITEM_QUANTITY = 50;

export default function CustomerOrderPage() {
  const { tableCode = 'A01' } = useParams();
  const [searchParams] = useSearchParams();
  const qrTokenFromUrl = searchParams.get('k') || '';

  const [menuData, setMenuData] = useState({ restaurant: null, categories: [], items: [] });
  const [sessionBundle, setSessionBundle] = useState(null);
  const sessionAccessRef = useRef(null);
  const loadSequenceRef = useRef(0);
  const [paymentCompletion, setPaymentCompletion] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef(null);
  const toastTimer = useRef(null);
  const cartRef = useRef(null);
  const activePanelRef = useRef(null);
  const menuDialogRef = useRef(null);
  const [selectedMenuItemId, setSelectedMenuItemId] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [activeTab, setActiveTab] = useState('MENU'); // 'MENU' | 'ORDERS' | 'BILL'
  const previousTab = useRef(activeTab);
  const [cart, setCart] = useState([]);
  const [orderNote, setOrderNote] = useState('');
  const [cartIdempotencyKey, setCartIdempotencyKey] = useState(() => `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  // Payment States
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('CASH'); // 'CASH' | 'VIETQR'
  const [declaredCashInput, setDeclaredCashInput] = useState('');
  const cashInputEdited = useRef(false);
  const [handoverChecked, setHandoverChecked] = useState(true);
  const [activeVietQr, setActiveVietQr] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message: displayText(message), type });
    clearTimeout(toastTimer.current);
    if (type !== 'error') {
      toastTimer.current = setTimeout(() => setToast(null), type === 'warning' ? 8000 : 4500);
    }
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  useEffect(() => {
    const previousTitle = document.title;
    const section = { MENU: 'Thực đơn', ORDERS: 'Đơn đã gọi', BILL: 'Thanh toán' }[activeTab];
    document.title = `${section} · Bàn ${tableCode}${menuData.restaurant?.name ? ` · ${menuData.restaurant.name}` : ''}`;
    return () => { document.title = previousTitle; };
  }, [activeTab, tableCode, menuData.restaurant?.name]);

  useEffect(() => {
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    activePanelRef.current?.focus({ preventScroll: true });
    activePanelRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [activeTab]);

  const storageKey = `qr_cust_session_${tableCode.toUpperCase()}`;

  const loadMenuAndSession = useCallback(async () => {
    const currentSessionIsClosed = () => {
      const current = sessionAccessRef.current;
      return current?.closed && current.tableCode === tableCode.trim().toUpperCase() && current.qrToken === qrTokenFromUrl;
    };
    const previousAccess = sessionAccessRef.current;
    const access = previousAccess?.tableCode === tableCode.trim().toUpperCase() && previousAccess.qrToken === qrTokenFromUrl
      ? previousAccess
      : null;
    const sequence = ++loadSequenceRef.current;
    setRefreshing(true);
    try {
      const [menuRes, scanRes] = await Promise.all([
        apiRequest('/customer/menu'),
        access ? apiRequest(`/customer/table-session/${encodeURIComponent(access.sessionId)}`, {
          headers: { 'x-customer-session-token': access.accessToken },
        }) : apiRequest('/customer/table-session/scan', {
          method: 'POST',
          body: {
            tableCode,
            qrSecretToken: qrTokenFromUrl,
          },
        }),
      ]);
      // A response started before the payment event must not reopen the old UI.
      if (sequence !== loadSequenceRef.current || (currentSessionIsClosed() && ![SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(scanRes?.session?.status))) return;
      setErrorBanner(null);
      setMenuData(menuRes);
      setSessionBundle(scanRes);
      setPaymentCompletion(null);
      if (scanRes?.session) {
        sessionAccessRef.current = {
          tableCode: tableCode.trim().toUpperCase(),
          qrToken: qrTokenFromUrl,
          sessionId: scanRes.session.id,
          accessToken: scanRes.session.customerAccessToken,
          billCode: scanRes.bill?.billCode,
          closed: [SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(scanRes.session.status),
        };
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            sessionId: scanRes.session.id,
            accessToken: scanRes.session.customerAccessToken,
          })
        );
      }
      if (scanRes?.bill?.balanceDueVnd && !cashInputEdited.current) {
        setDeclaredCashInput(String(scanRes.bill.balanceDueVnd));
      }
    } catch (err) {
      if (sequence !== loadSequenceRef.current) return;
      if (access && err.code === 'SESSION_ALREADY_CLOSED') {
        access.closed = true;
        if (sessionAccessRef.current?.sessionId === access.sessionId) sessionAccessRef.current.closed = true;
        setErrorBanner(null);
        setPaymentCompletion(null);
        setSessionBundle((current) => err.details?.receipt || (current?.session?.id === access.sessionId
          ? { ...current, session: { ...current.session, status: SESSION_STATUS.CLOSED } }
          : current));
        if (err.details?.receipt) { menuDialogRef.current?.close(); setActiveTab('BILL'); }
      } else {
        setErrorBanner(err.message);
      }
    } finally {
      if (sequence === loadSequenceRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [tableCode, qrTokenFromUrl, storageKey]);

  useEffect(() => {
    loadMenuAndSession();
  }, [loadMenuAndSession]);

  // Kết nối Socket.IO thời gian thực cho bàn ăn
  useEffect(() => {
    if (!sessionBundle?.session?.id) return;
    const socket = getSocket();
    let resyncTimer;
    const handleResync = () => {
      if (resyncTimer) return;
      resyncTimer = setTimeout(() => {
        resyncTimer = null;
        loadMenuAndSession();
      }, 150);
    };
    const handleRealtimeRefresh = () => {
      loadMenuAndSession();
    };
    const joinSession = () => {
      socket.emit(sessionAccessRef.current?.closed ? 'join:receipt' : 'join:table-session', {
        tableSessionId: sessionBundle.session.id,
        customerAccessToken: sessionBundle.session.customerAccessToken,
      });
    };
    const handleConnect = () => {
      joinSession();
      handleResync();
    };
    socket.on('connect', handleConnect);
    if (socket.connected) joinSession();
    socket.on('joined:table-session', handleResync);
    socket.on('joined:receipt', handleResync);
    socket.on('join:table-session:error', handleResync);
    socket.on('sync:required', handleResync);
    socket.on('payment:refunded', handleResync);

    const handleConfirmedPayment = (payload, message) => {
      const access = sessionAccessRef.current;
      if (!access || typeof payload?.billCode !== 'string' || typeof payload?.tableCode !== 'string') return;
      if (payload.billCode !== access.billCode || payload.tableCode.toUpperCase() !== access.tableCode) return;
      if (payload.billStatus === BILL_STATUS.PAID) {
        access.closed = true;
        setPaymentCompletion(payload);
        setErrorBanner(null);
        setSessionBundle((current) => current?.session?.id === access.sessionId
          ? { ...current, session: { ...current.session, status: SESSION_STATUS.CLOSED } }
          : current);
        menuDialogRef.current?.close();
        setActiveTab('BILL');
      } else {
        handleRealtimeRefresh();
      }
      showToast(message, 'success');
    };
    const handleCashConfirmed = (payload) => handleConfirmedPayment(payload, 'Nhân viên đã xác nhận thu tiền mặt thành công. Cảm ơn quý khách!');
    const handleVietQrVerified = (payload) => handleConfirmedPayment(payload, 'Đã xác thực chuyển khoản VietQR thành công. Cảm ơn quý khách!');

    socket.on('order:new', handleRealtimeRefresh);
    socket.on('order:status_changed', handleRealtimeRefresh);
    socket.on('order:item_cancelled', (payload) => {
      showToast(`Thông báo từ bếp: Món "${payload.itemNameVi}" đã hủy (${payload.reasonVi})`, 'warning');
      handleRealtimeRefresh();
    });
    socket.on('menu:availability_changed', handleRealtimeRefresh);
    socket.on('menu:updated', handleRealtimeRefresh);
    socket.on('session:activated', () => {
      showToast('Nhân viên đã xác nhận bàn của quý khách!', 'success');
      handleRealtimeRefresh();
    });
    socket.on('payment:cash_confirmed', handleCashConfirmed);
    socket.on('payment:cash_declaration_rejected', (payload) => {
      showToast(`Thu ngân phản hồi: ${payload.reasonVi}`, 'error');
      handleRealtimeRefresh();
    });
    socket.on('payment:vietqr_verified', handleVietQrVerified);
    socket.on('bill:unlocked', handleRealtimeRefresh);

    return () => {
      clearTimeout(resyncTimer);
      socket.off('joined:table-session', handleResync);
      socket.off('joined:receipt', handleResync);
      socket.off('join:table-session:error', handleResync);
      socket.off('sync:required', handleResync);
      socket.off('payment:refunded', handleResync);
      socket.off('connect', handleConnect);
      socket.off('order:new', handleRealtimeRefresh);
      socket.off('order:status_changed', handleRealtimeRefresh);
      socket.off('order:item_cancelled');
      socket.off('menu:availability_changed', handleRealtimeRefresh);
      socket.off('menu:updated', handleRealtimeRefresh);
      socket.off('session:activated');
      socket.off('payment:cash_confirmed', handleCashConfirmed);
      socket.off('payment:cash_declaration_rejected');
      socket.off('payment:vietqr_verified', handleVietQrVerified);
      socket.off('bill:unlocked', handleRealtimeRefresh);
    };
  }, [sessionBundle?.session?.id, sessionBundle?.session?.customerAccessToken, sessionBundle?.session?.status, loadMenuAndSession, showToast]);

  const filteredItems = useMemo(() => {
    const normalize = (value) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
    const query = normalize(searchQuery.trim());
    return menuData.items.filter((item) =>
      (selectedCategory === 'ALL' || item.categoryId === selectedCategory) &&
      (!query || normalize(`${item.nameVi} ${item.descriptionVi || ''}`).includes(query))
    );
  }, [menuData.items, selectedCategory, searchQuery]);

  const pricedCart = useMemo(() => cart.map((cartItem) => ({
    ...cartItem,
    priceVnd: menuData.items.find((item) => item.id === cartItem.menuItemId)?.priceVnd ?? cartItem.priceVnd,
  })), [cart, menuData.items]);

  const cartPricesChanged = pricedCart.some((item, index) => item.priceVnd !== cart[index].priceVnd);
  const cartTotalVnd = useMemo(
    () => pricedCart.reduce((sum, item) => sum + item.priceVnd * item.quantity, 0),
    [pricedCart]
  );

  const cartTotalQty = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );
  const hasUnavailableCartItems = cart.some((cartItem) =>
    !menuData.items.some((item) => item.id === cartItem.menuItemId && item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE)
  );

  const selectedMenuItem = menuData.items.find((item) => item.id === selectedMenuItemId) || null;
  const selectedItemInCart = cart.find((item) => item.menuItemId === selectedMenuItemId);

  useEffect(() => {
    const dialog = menuDialogRef.current;
    if (!dialog) return;
    if (selectedMenuItem?.id && !dialog.open) dialog.showModal();
    if (!selectedMenuItem?.id && dialog.open) dialog.close();
  }, [selectedMenuItem?.id]);

  const addToCart = (menuItem) => {
    if (submitting || isOrderingBlocked) return;
    if (menuItem.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE) {
      showToast(`Món "${menuItem.nameVi}" hiện đang tạm hết hàng.`, 'error');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === menuItem.id);
      if (existing) {
        return prev.map((c) =>
          c.menuItemId === menuItem.id ? { ...c, quantity: Math.min(MAX_ITEM_QUANTITY, c.quantity + 1) } : c
        );
      }
      return [
        ...prev,
        {
          menuItemId: menuItem.id,
          nameVi: menuItem.nameVi,
          priceVnd: menuItem.priceVnd,
          quantity: 1,
          specialNoteVi: '',
        },
      ];
    });
  };

  const updateCartQty = (menuItemId, delta) => {
    if (submitting) return;
    if (delta > 0 && (isOrderingBlocked || !menuData.items.some((item) => item.id === menuItemId && item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE))) return;
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: Math.min(MAX_ITEM_QUANTITY, c.quantity + delta) } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const updateCartItemNote = (menuItemId, note) => {
    if (submitting) return;
    setCart((prev) =>
      prev.map((c) => (c.menuItemId === menuItemId ? { ...c, specialNoteVi: note } : c))
    );
  };

  const focusCart = () => {
    const element = cartRef.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  const handleSubmitOrder = async () => {
    if (!sessionBundle?.session || cart.length === 0 || submitting || isOrderingBlocked || hasUnavailableCartItems) return;
    setSubmitting(true);
    try {
      await apiRequest('/customer/orders', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
          'idempotency-key': cartIdempotencyKey,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            quantity: c.quantity,
            specialNoteVi: c.specialNoteVi,
          })),
          noteVi: orderNote,
          idempotencyKey: cartIdempotencyKey,
        },
      });
      setCart([]);
      setOrderNote('');
      setCartIdempotencyKey(`ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      showToast('Đã gửi đơn gọi món xuống bếp thành công!', 'success');
      setActiveTab('ORDERS');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockBillForAddOn = async () => {
    if (!sessionBundle?.session) return;
    setSubmitting(true);
    try {
      await apiRequest('/customer/bill/unlock', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      setActiveVietQr(null);
      showToast('Đã mở khóa hóa đơn. Quý khách có thể chọn thêm món mới!', 'success');
      setActiveTab('MENU');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // BƯỚC 1: KHÁCH KHAI BÁO SỐ TIỀN MẶT ĐƯA
  const handleDeclareCashPayment = async (e) => {
    e.preventDefault();
    if (!sessionBundle?.session || submitting) return;
    if (!cashAmountValid) return;
    setSubmitting(true);
    try {
      const res = await apiRequest('/customer/payments/cash-declaration', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
          declaredCashAmountVnd: numericDeclaredCash,
          customerHandoverConfirmed: handoverChecked,
          idempotencyKey: `cdecl-${sessionBundle.bill.id}-${numericDeclaredCash}-${Date.now()}`,
        },
      });
      showToast(res.messageVi, 'success');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateVietQr = async () => {
    if (!sessionBundle?.session || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest('/customer/payments/vietqr', {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          tableSessionId: sessionBundle.session.id,
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      setActiveVietQr(res.bankTransfer);
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimBankTransferred = async (transferId) => {
    if (!sessionBundle?.session || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest(`/customer/payments/vietqr/${transferId}/claim`, {
        method: 'POST',
        headers: {
          'x-customer-session-token': sessionBundle.session.customerAccessToken,
        },
        body: {
          customerAccessToken: sessionBundle.session.customerAccessToken,
        },
      });
      showToast(res.messageVi, 'success');
      await loadMenuAndSession();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const copyPaymentValue = async (value, label) => {
    try {
      await navigator.clipboard.writeText(String(value));
      showToast(`Đã sao chép ${label}.`);
    } catch {
      showToast('Không thể sao chép tự động. Quý khách có thể nhấn giữ để chọn thông tin.', 'warning');
    }
  };

  const bill = sessionBundle?.bill;
  const session = sessionBundle?.session;
  const confirmedCompletion = paymentCompletion?.billCode === bill?.billCode ? paymentCompletion : null;
  const isBillPaid = [BILL_STATUS.PAID, BILL_STATUS.REFUNDED_PARTIAL, BILL_STATUS.REFUNDED_FULL].includes(bill?.status) || confirmedCompletion?.billStatus === BILL_STATUS.PAID;
  const isBillLocked = bill?.status === BILL_STATUS.LOCKED_FOR_PAYMENT || session?.status === SESSION_STATUS.PAYMENT_IN_PROGRESS;
  const isSessionFinished = [SESSION_STATUS.PAID, SESSION_STATUS.CLOSED, SESSION_STATUS.CANCELLED].includes(session?.status);
  const isOrderingBlocked = isBillLocked || isSessionFinished;
  const latestCashDecl = sessionBundle?.cashDeclarations?.[0] || null;
  const latestCashConf = confirmedCompletion?.confirmation || sessionBundle?.cashConfirmations?.[0] || null;
  const currentBankTransfer = sessionBundle?.bankTransfers?.[0];
  const latestBankTransfer = currentBankTransfer
    ? { ...(activeVietQr?.id === currentBankTransfer.id ? activeVietQr : {}), ...currentBankTransfer }
    : activeVietQr;
  const cashDeclarationPending = [CASH_DECLARATION_STATUS.DECLARED, CASH_DECLARATION_STATUS.HANDOVER_CLAIMED].includes(latestCashDecl?.status);
  const bankTransferPending = [BANK_TRANSFER_STATUS.PENDING_VERIFICATION, BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED].includes(latestBankTransfer?.status);

  const declaredCashAmount = Number(declaredCashInput);
  const cashAmountValid = declaredCashInput.trim() !== '' && Number.isSafeInteger(declaredCashAmount) && declaredCashAmount >= bill?.balanceDueVnd;
  const numericDeclaredCash = Number.isSafeInteger(declaredCashAmount) && declaredCashAmount >= 0 ? declaredCashAmount : 0;
  const expectedChangePreviewVnd =
    bill && numericDeclaredCash >= bill.balanceDueVnd
      ? numericDeclaredCash - bill.balanceDueVnd
      : 0;

  if (loading) {
    return (
      <main className="customer-page customer-loading min-h-screen mx-auto" aria-busy="true">
        <div className="loading-message" role="status" aria-live="polite">
          <span className="loading-brand"><Utensils size={24} aria-hidden="true" /></span>
          <div>
            <h1>Đang chuẩn bị thực đơn</h1>
            <p>Vui lòng chờ một chút · Bàn {tableCode}</p>
          </div>
          <LoaderCircle className="animate-spin" size={20} aria-hidden="true" />
        </div>
        <div className="loading-placeholder" aria-hidden="true">
          <div className="skeleton skeleton-banner" />
          <div className="skeleton skeleton-search" />
          <div className="menu-grid">
            {[0, 1, 2].map((index) => (
              <div className="skeleton-card" key={index}>
                <div className="skeleton skeleton-photo" />
                <div className="skeleton skeleton-line" />
                <div className="skeleton skeleton-line skeleton-short" />
              </div>
            ))}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="customer-page min-h-screen pb-28 mx-auto">
      {/* Toast thông báo */}
      {toast && (
        <div role={toast.type === 'error' ? 'alert' : 'status'} aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          className={`customer-toast fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold max-w-md w-[92%] flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : toast.type === 'warning'
              ? 'bg-amber-600 text-white'
              : 'bg-emerald-600 text-white'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />}
          <span>{toast.message}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => { clearTimeout(toastTimer.current); setToast(null); }}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Header Nhà Hàng & Thông Tin Bàn */}
      <header className="restaurant-header tp-table-header">
        <div className="tp-table-topline">
          <Link to="/" className="tp-table-brand" aria-label="Về trang chủ Tâm Phúc">
            <span className="tp-brand-mark"><BrandMark /></span>
            <div><h1 title={menuData.restaurant?.name}>{menuData.restaurant?.name || 'Tâm Phúc'}</h1>
              <small>{menuData.restaurant?.address || 'BẾP VIỆT · ẤM TÌNH THÂN'}</small>
            </div>
          </Link>
          <div className="tp-table-badge">
            <span>BÀN CỦA BẠN</span>
            <strong>{sessionBundle?.table?.tableCode || tableCode}</strong>
          </div>
        </div>

        {/* Thanh trạng thái phiên phục vụ */}
        {session && (
          <div data-status={session.status} className="session-state mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`session-dot inline-block w-2 h-2 rounded-full ${session.status === SESSION_STATUS.ACTIVE ? 'animate-pulse' : ''}`} />
              <span>Khách vào lúc {displayTime(session.openedAt)}</span>
            </div>
            <span className="bg-black/20 px-2.5 py-0.5 rounded-full font-medium">
              {SESSION_STATUS_LABELS_VI[session.status] || session.status}
            </span>
          </div>
        )}
      </header>

      {errorBanner && (
        <div role="alert" className={`session-error m-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-start gap-2.5 ${!session ? 'session-error-initial' : ''}`}>
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-bold">{session ? 'Chưa cập nhật được thông tin bàn' : 'Chưa thể mở thực đơn'}</h2>
            <p className="mt-0.5">{errorBanner}</p>
            <p className="session-error-help">Quý khách kiểm tra kết nối và thử lại. Nếu vẫn gặp lỗi, vui lòng nhờ nhân viên hỗ trợ tại bàn.</p>
            <button type="button" disabled={refreshing} className="session-retry mt-3 font-bold" onClick={loadMenuAndSession}>
              {refreshing ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
              {refreshing ? 'Đang kết nối…' : 'Thử kết nối lại'}
            </button>
          </div>
        </div>
      )}

      {isSessionFinished && (
        <div className="session-complete-notice" role="status">
          <Receipt size={22} aria-hidden="true" />
          <div>
            <h2>Bàn đã kết thúc phục vụ</h2>
            <p>Bạn có thể xem lại món đã gọi và hóa đơn. Nếu cần gọi thêm, hãy nhờ nhân viên hỗ trợ.</p>
          </div>
        </div>
      )}

      {/* Cảnh báo nếu hóa đơn đang khóa chờ thanh toán */}
      {isBillLocked && !isSessionFinished && bill && (
        <div className="mx-4 mt-3 p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex items-center justify-between gap-3">
          <div className="text-xs text-amber-900">
            <div className="font-bold flex items-center gap-1.5 text-amber-800">
              <Clock className="w-4 h-4" />
              Đang chờ nhân viên xác nhận tiền ({formatVnd(bill.balanceDueVnd)})
            </div>
            <p className="mt-0.5">
              Hóa đơn đang tạm khóa gọi thêm món để đảm bảo chính xác số tiền thanh toán.
            </p>
          </div>
          <button
            onClick={handleUnlockBillForAddOn}
            disabled={submitting}
            className="shrink-0 px-3 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1"
          >
            <Unlock className="w-3.5 h-3.5" />
            Gọi thêm món
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      {!(errorBanner && !session) && (
      <nav aria-label="Điều hướng bàn ăn" className="customer-tabs grid grid-cols-3 bg-white border-b border-slate-200 z-20">
        <button
          aria-current={activeTab === 'MENU' ? 'page' : undefined}
          aria-controls="customer-panel"
          onClick={() => setActiveTab('MENU')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'MENU'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <Utensils className="w-4 h-4" />
          Thực đơn
        </button>
        <button
          aria-current={activeTab === 'ORDERS' ? 'page' : undefined}
          aria-controls="customer-panel"
          onClick={() => setActiveTab('ORDERS')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'ORDERS'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <ChefHat className="w-4 h-4" />
          Đơn đã gọi ({sessionBundle?.orders?.length || 0})
        </button>
        <button
          aria-current={activeTab === 'BILL' ? 'page' : undefined}
          aria-controls="customer-panel"
          onClick={() => setActiveTab('BILL')}
          className={`py-3 text-sm font-semibold border-b-2 flex items-center justify-center gap-1.5 ${
            activeTab === 'BILL'
              ? 'border-amber-600 text-amber-700 bg-amber-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          <Receipt className="w-4 h-4" />
          Thanh toán
        </button>
      </nav>
      )}

      {/* Keep the cart shortcut ahead of menu cards in keyboard order. */}
      {activeTab === 'MENU' && cart.length > 0 && (
        <div className="cart-dock fixed bottom-0 left-1/2 -translate-x-1/2 w-full bg-slate-900 text-white p-3.5 flex items-center justify-between z-40 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600 flex items-center justify-center font-extrabold">
              {cartTotalQty}
            </div>
            <div>
              <div className="text-xs text-slate-300">Chưa gửi bếp</div>
              <div className="font-extrabold text-base text-amber-400">
                {formatVnd(cartTotalVnd)}
              </div>
            </div>
          </div>
          <button
            aria-label="Xem giỏ hàng"
            onClick={focusCart}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
          >
            Xem giỏ <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* TAB 1: THỰC ĐƠN & GIỎ HÀNG */}
      {activeTab === 'MENU' && (session || !errorBanner) && (
        <div ref={activePanelRef} id="customer-panel" tabIndex={-1} aria-label="Thực đơn tại bàn" className="customer-panel menu-section p-4 space-y-4">
          <section className="menu-welcome" aria-labelledby="menu-title">
            <div><span className="eyebrow">BỮA NGON, THÊM GẮN KẾT</span>
              <h2 id="menu-title">Bữa ngon, thêm gắn kết.</h2>
              <p>Chọn món yêu thích, gửi đến bếp và tận hưởng thời gian bên nhau.</p>
              <a href="#menu-list" className="welcome-link">Khám phá thực đơn <ArrowRight size={16} /></a>
            </div>
            <div className="tp-table-welcome-photo"><img src="/images/vietnamese-table.jpg" width="1536" height="1024" alt="Bữa cơm Việt ấm áp" decoding="async" /></div>
          </section>
          <div className="menu-heading">
            <div>
              <span className="eyebrow">THỰC ĐƠN TẠI BÀN</span>
              <h2>Hôm nay ăn gì?</h2>
            </div>
            <div className="menu-search" role="search" aria-label="Tìm trong thực đơn">
              <Search size={18} aria-hidden="true" />
              <label htmlFor="menu-search" className="sr-only">Tìm món ăn</label>
              <input
                ref={searchInputRef}
                id="menu-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm món bạn thích…"
                aria-describedby="menu-result-count"
              />
              {searchQuery && (
                <button type="button" aria-label="Xóa từ khóa tìm kiếm" onClick={() => { setSearchQuery(''); searchInputRef.current?.focus(); }}>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {/* Bộ lọc danh mục */}
          <div className="category-list flex gap-2 overflow-x-auto pb-1">
            <button
              aria-pressed={selectedCategory === 'ALL'}
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                selectedCategory === 'ALL'
                  ? 'bg-amber-700 text-white shadow-sm'
                  : 'bg-white text-slate-700 border border-slate-200'
              }`}
            >
              Tất cả món ({menuData.items.length})
            </button>
            {menuData.categories.map((cat) => (
              <button
                key={cat.id}
                aria-pressed={selectedCategory === cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                  selectedCategory === cat.id
                    ? 'bg-amber-700 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                {cat.nameVi}
              </button>
            ))}
          </div>

          {/* Danh sách món ăn */}
          <p id="menu-result-count" className="menu-result-count" role="status" aria-live="polite">
            {filteredItems.length} món {selectedCategory === 'ALL' ? 'trong thực đơn' : 'trong danh mục'}
            {searchQuery.trim() && ` · Kết quả cho “${searchQuery.trim()}”`}
          </p>
          <div id="menu-list" className="menu-grid">
            {filteredItems.length === 0 && (
              <div className="menu-empty">
                <Search size={32} aria-hidden="true" />
                <h3>Chưa tìm thấy món phù hợp</h3>
                <p>Thử tên món khác hoặc xem toàn bộ thực đơn.</p>
                <button onClick={() => { setSearchQuery(''); setSelectedCategory('ALL'); searchInputRef.current?.focus(); }}>Xem tất cả món</button>
              </div>
            )}
            {filteredItems.map((item) => {
              const isAvailable = item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE;
              const inCart = cart.find((c) => c.menuItemId === item.id);

              return (
                <div
                  key={item.id}
                  className={`menu-card bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex gap-3 ${
                    !isAvailable ? 'menu-card-unavailable bg-slate-50' : ''
                  }`}
                >
                  <button type="button" className="menu-image-button" aria-label={`Xem chi tiết ${item.nameVi}`} onClick={() => setSelectedMenuItemId(item.id)}>
                    <img
                      src={item.imageUrl || '/food-placeholder.svg'}
                      loading="lazy"
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/food-placeholder.svg'; }}
                      alt=""
                    />
                    <span aria-hidden="true"><Maximize2 size={14} /></span>
                  </button>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-slate-900 text-sm leading-snug">
                          <button type="button" className="menu-item-name" onClick={() => setSelectedMenuItemId(item.id)}>{item.nameVi}</button>
                        </h3>
                        <span
                          className={`menu-availability text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            isAvailable
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {MENU_AVAILABILITY_LABELS_VI[item.availabilityStatus]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-1">
                        {item.descriptionVi}
                      </p>
                    </div>

                    <div className="menu-card-actions flex items-center justify-between mt-2.5 pt-2 border-t border-slate-100">
                      <span className="font-extrabold text-amber-700 text-sm">
                        {formatVnd(item.priceVnd)}
                      </span>

                      {!isAvailable ? (
                        <span className="text-xs text-red-600 font-semibold">Tạm hết hàng</span>
                      ) : inCart ? (
                        <div className="quantity-control card-quantity-control" role="group" aria-label={`Số lượng ${item.nameVi}`}>
                          <button
                            aria-label={`Giảm số lượng ${item.nameVi}`}
                            disabled={submitting}
                            onClick={() => updateCartQty(item.id, -1)}
                            className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="quantity-value font-bold text-sm w-5 text-center" aria-live="polite">
                            {inCart.quantity}
                          </span>
                          <button
                            aria-label={`Tăng số lượng ${item.nameVi}`}
                            disabled={submitting || isOrderingBlocked || inCart.quantity >= MAX_ITEM_QUANTITY}
                            onClick={() => updateCartQty(item.id, 1)}
                            className="w-7 h-7 rounded-lg bg-amber-600 hover:bg-amber-700 flex items-center justify-center text-white"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => addToCart(item)}
                          aria-label={`Chọn món ${item.nameVi}`}
                          disabled={submitting || isOrderingBlocked}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Chọn món
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Giỏ hàng & Xác nhận gửi bếp */}
          {cart.length > 0 && (
            <div ref={cartRef} id="cart-review" tabIndex={-1} className="cart-review bg-white rounded-2xl p-4 border-2 border-amber-500 shadow-lg space-y-3 mt-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                  <ShoppingCart className="w-4 h-4 text-amber-600" />
                  Giỏ hàng đang chọn ({cartTotalQty} món)
                </h3>
                <button
                  onClick={() => setCart([])}
                  disabled={submitting}
                  className="text-xs text-red-600 hover:underline font-medium"
                >
                  Xóa giỏ hàng
                </button>
              </div>

              {cartPricesChanged && <p className="cart-price-update" role="status"><AlertTriangle size={16} aria-hidden="true" />Giá thực đơn vừa cập nhật. Tạm tính dưới đây dùng giá hiện tại; quý khách vui lòng kiểm tra trước khi gửi bếp.</p>}

              <div className="space-y-2.5">
                {pricedCart.map((c) => (
                  <div key={c.menuItemId} className="cart-item text-xs space-y-1 bg-slate-50 p-2.5 rounded-lg">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <div>
                        <h4>{c.nameVi}</h4>
                        <p className="cart-unit-price">Đơn giá: {formatVnd(c.priceVnd)}</p>
                      </div>
                      <span className="cart-line-total">{formatVnd(c.priceVnd * c.quantity)}</span>
                    </div>
                    <div className="cart-item-controls">
                      <div className="cart-quantity-label">
                        <span className="text-slate-500">Số lượng</span>
                        <button type="button" className="cart-remove" disabled={submitting} aria-label={`Bỏ ${c.nameVi} khỏi giỏ`} onClick={() => setCart((current) => current.filter((item) => item.menuItemId !== c.menuItemId))}>
                          <Trash2 size={14} aria-hidden="true" /> Bỏ món
                        </button>
                      </div>
                      <div className="quantity-control" role="group" aria-label={`Số lượng ${c.nameVi} trong giỏ`}>
                        <button
                          type="button"
                          aria-label={`Giảm ${c.nameVi} trong giỏ`}
                          disabled={submitting}
                          onClick={() => updateCartQty(c.menuItemId, -1)}
                        ><Minus size={16} aria-hidden="true" /></button>
                        <output aria-live="polite">{c.quantity}</output>
                        <button
                          type="button"
                          aria-label={`Tăng ${c.nameVi} trong giỏ`}
                          disabled={submitting || isOrderingBlocked || c.quantity >= MAX_ITEM_QUANTITY || !menuData.items.some((item) => item.id === c.menuItemId && item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE)}
                          onClick={() => updateCartQty(c.menuItemId, 1)}
                        ><Plus size={16} aria-hidden="true" /></button>
                      </div>
                    </div>
                    {c.quantity >= MAX_ITEM_QUANTITY && <p className="cart-limit-note">Số lượng tối đa cho mỗi món trong một lần gọi: {MAX_ITEM_QUANTITY}.</p>}
                    {!menuData.items.some((item) => item.id === c.menuItemId && item.availabilityStatus === MENU_AVAILABILITY.AVAILABLE) && (
                      <p className="cart-unavailable" role="status"><AlertTriangle size={16} aria-hidden="true" />Món này hiện không phục vụ. Bạn vui lòng chọn món khác.</p>
                    )}
                    <label className="cart-note-label" htmlFor={`cart-note-${c.menuItemId}`}>Ghi chú cho bếp <span>(không bắt buộc)</span></label>
                    <textarea
                      id={`cart-note-${c.menuItemId}`}
                      rows={2}
                      disabled={submitting}
                      aria-label={`Ghi chú cho ${c.nameVi}`}
                      placeholder="Ví dụ: Ít cay, không hành…"
                      value={c.specialNoteVi}
                      onChange={(e) => updateCartItemNote(c.menuItemId, e.target.value)}
                      className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                ))}
              </div>

              <label className="cart-note-label" htmlFor="order-note">Ghi chú cho lần gọi này <span>(không bắt buộc)</span></label>
              <textarea
                id="order-note"
                rows={2}
                disabled={submitting}
                aria-label="Ghi chú chung cho đợt gọi món"
                placeholder="Ghi chú chung cho cả đợt gọi món..."
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />

              <p className="cart-review-hint"><ChefHat size={16} aria-hidden="true" />
                Kiểm tra món và ghi chú trước khi gửi. Bếp sẽ nhận đơn sau bước này.
              </p>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">Tạm tính đợt gọi này</div>
                  <div className="text-lg font-extrabold text-amber-700">
                    {formatVnd(cartTotalVnd)}
                  </div>
                </div>
                <button
                  onClick={handleSubmitOrder}
                  disabled={submitting || isOrderingBlocked || hasUnavailableCartItems}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white font-bold text-sm shadow-md"
                >
                  {submitting ? 'Đang gửi đơn...' : hasUnavailableCartItems ? 'Kiểm tra món trong giỏ' : 'Gửi món cho bếp'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: THEO DÕI MÓN ĐÃ GỌI */}
      {activeTab === 'ORDERS' && (
        <div ref={activePanelRef} id="customer-panel" tabIndex={-1} aria-labelledby="orders-title" className="customer-panel orders-section p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="orders-title" className="font-bold text-slate-800 text-sm">
              Đơn đã gọi · Bàn {sessionBundle?.table?.tableCode || tableCode}
            </h2>
            <button
              onClick={loadMenuAndSession}
              disabled={refreshing}
              className="text-xs text-amber-700 font-semibold flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {refreshing ? 'Đang cập nhật…' : 'Làm mới'}
            </button>
          </div>

          {!sessionBundle?.orders?.length ? (
            <div className="order-empty bg-white rounded-xl p-8 text-center border border-slate-200 space-y-2">
              <ChefHat className="w-10 h-10 text-slate-400 mx-auto" />
              <div className="font-semibold text-slate-700 text-sm">Bàn chưa có đơn gọi món nào</div>
              <p className="text-xs text-slate-500">
                Quý khách vui lòng chọn món tại mục Thực đơn để gửi xuống bếp.
              </p>
              <button onClick={() => setActiveTab('MENU')} className="px-5 py-2.5 rounded-xl bg-amber-600 text-white text-sm font-semibold mt-3">
                Khám phá thực đơn
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {sessionBundle.orders.map((ord) => (
                <div
                  key={ord.id}
                  className="order-card bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="order-identity">
                      <span className="order-batch" aria-hidden="true">{String(ord.batchNumber).padStart(2, '0')}</span>
                      <div>
                      <span className="text-xs font-bold text-amber-700">
                        Lần gọi {ord.batchNumber}
                      </span>
                      <p className="order-code">{displayDate(ord.submittedAt)}</p>
                      <time dateTime={ord.submittedAt} className="text-[11px] text-slate-500">
                        Lúc {new Date(ord.submittedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                      </time>
                      </div>
                    </div>
                    <span data-status={ord.status} className="order-status px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                      {[ORDER_STATUS.READY, ORDER_STATUS.SERVED].includes(ord.status)
                        ? <CheckCircle2 size={14} aria-hidden="true" />
                        : ord.status === ORDER_STATUS.CANCELLED
                          ? <X size={14} aria-hidden="true" />
                          : <Clock size={14} aria-hidden="true" />}
                      {ORDER_STATUS_LABELS_VI[ord.status] || ord.status}
                    </span>
                  </div>
                  {ord.noteVi && <p className="order-note"><ChefHat size={16} aria-hidden="true" /><span>Ghi chú chung: {ord.noteVi}</span></p>}

                  <div className="space-y-2">
                    {ord.items.map((item) => (
                      <div
                        key={item.id}
                        className={`flex items-start justify-between text-xs ${
                          item.status === 'CANCELLED' ? 'order-item-cancelled text-slate-500' : 'text-slate-800'
                        }`}
                      >
                        <div className="order-item-body">
                          <div className="order-item-name font-semibold">
                            {item.itemNameViSnapshot} x {item.quantity}
                          </div>
                          {item.specialNoteVi && (
                            <div className="text-[11px] text-slate-500">Ghi chú: {item.specialNoteVi}</div>
                          )}
                          {item.cancelReason && (
                            <div className="text-[11px] text-red-600 font-medium">
                              Đã hủy: {item.cancelReason}
                            </div>
                          )}
                        </div>
                        <div className="text-right">
                          <div className="order-item-total font-bold">{formatVnd(item.lineTotalVnd)}</div>
                          <div className="text-[10px] text-slate-500">
                            {ORDER_STATUS_LABELS_VI[item.status] || item.status}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="order-actions flex gap-2 pt-2">
            <button
              onClick={() => setActiveTab('MENU')}
              disabled={isSessionFinished}
              className="flex-1 py-2.5 rounded-xl bg-white border border-amber-600 text-amber-700 font-bold text-xs"
            >
              <Plus size={16} aria-hidden="true" /> Gọi thêm món
            </button>
            <button
              onClick={() => setActiveTab('BILL')}
              className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
            >
              Xem hóa đơn
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: XEM HÓA ĐƠN & THANH TOÁN (TIỀN MẶT 3 BƯỚC HOẶC VIETQR) */}
      {activeTab === 'BILL' && bill && (
        <div ref={activePanelRef} id="customer-panel" tabIndex={-1} aria-label="Hóa đơn và thanh toán" className="customer-panel checkout-section p-4 space-y-4">
          {/* Tóm tắt hóa đơn */}
          <div className="bill-summary bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div>
                <h2 className="font-bold text-slate-900 text-sm">
                  Hóa đơn của bàn {tableCode}
                </h2>
                <p className="text-xs text-slate-500">
                  Ngày {displayDate(session?.openedAt)} · Khách vào lúc {displayTime(session?.openedAt)}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                  isBillPaid
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {isBillPaid ? BILL_STATUS_LABELS_VI[bill.refundedAmountVnd > 0 ? bill.status : BILL_STATUS.PAID] : isSessionFinished ? 'Phiên đã đóng' : BILL_STATUS_LABELS_VI[bill.status] || bill.status}
              </span>
            </div>

            {(!isSessionFinished || isBillPaid) && <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Tổng tiền món ăn:</span>
                <span className="font-semibold text-slate-900">{formatVnd(bill.subtotalVnd)}</span>
              </div>
              {bill.discountVnd > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Giảm giá:</span>
                  <span>-{formatVnd(bill.discountVnd)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-100">
                <span>Tổng thanh toán:</span>
                <span className="text-amber-700 text-base">{formatVnd(bill.totalAmountVnd)}</span>
              </div>
              {bill.paidAmountVnd > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Đã nhận tiền:</span>
                  <span>{formatVnd(bill.paidAmountVnd)}</span>
                </div>
              )}
              {bill.refundedAmountVnd > 0 && <>
                <div className="flex justify-between text-amber-800 font-semibold">
                  <span>Đã hoàn cho khách:</span><span>{formatVnd(bill.refundedAmountVnd)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Còn lại sau hoàn tiền:</span><span>{formatVnd(Math.max(0, bill.paidAmountVnd - bill.refundedAmountVnd))}</span>
                </div>
              </>}
              <div className={`bill-balance flex justify-between text-sm font-bold ${bill.balanceDueVnd > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                <span>Số tiền còn phải thanh toán:</span>
                <span>{formatVnd(bill.balanceDueVnd)}</span>
              </div>
            </div>}
          </div>

          {/* Trạng thái khi ĐÃ THANH TOÁN ĐỦ */}
          {isBillPaid ? (
            <div className="payment-success bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 text-center space-y-2">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <h3 className="font-extrabold text-emerald-900 text-base">
                {bill.refundedAmountVnd > 0 ? 'Đã hoàn tiền cho khách' : 'Thanh toán hoàn tất'}
              </h3>
              <p className="text-xs text-emerald-800">
                {bill.refundedAmountVnd > 0
                  ? `Nhà hàng đã hoàn ${formatVnd(bill.refundedAmountVnd)} cho hóa đơn của bàn ${tableCode}. Quý khách có thể xem lại biên lai thu tiền bên dưới.`
                  : <>Hóa đơn của bàn {tableCode}{!confirmedCompletion && ` (${formatVnd(bill.totalAmountVnd)})`} đã được xác nhận thu đủ. Cảm ơn quý khách và hẹn gặp lại!</>}
              </p>
              {latestCashConf && (
                <div className="mt-3 p-3 bg-white rounded-xl text-left text-xs space-y-1 border border-emerald-200">
                  <div className="font-bold text-slate-800">Biên lai xác nhận thu tiền mặt:</div>
                  <div className="flex justify-between">
                    <span>Tiền khách đưa thực tế:</span>
                    <span className="font-semibold">{formatVnd(latestCashConf.actualCashReceivedVnd)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tiền thừa đã thối lại:</span>
                    <span className="font-semibold">{formatVnd(latestCashConf.actualChangeReturnedVnd)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-800">
                    <span>Thực thu vào hóa đơn:</span>
                    <span>{formatVnd(latestCashConf.netCashCollectedVnd)}</span>
                  </div>
                </div>
              )}
            </div>
          ) : isSessionFinished ? (
            <div className="bill-no-balance menu-empty">
              <Receipt size={36} aria-hidden="true" />
              <h3>Bàn đã thanh toán</h3>
              <p>Không thể tiếp tục thanh toán hoặc gọi món trong phiên này. Vui lòng nhờ nhân viên hỗ trợ nếu cần đối chiếu hóa đơn cuối cùng.</p>
            </div>
          ) : bill.balanceDueVnd <= 0 ? (
            <div className="bill-no-balance menu-empty">
              <Receipt size={36} aria-hidden="true" />
              <h3>Chưa có khoản cần thanh toán</h3>
              <p>Hóa đơn hiện không có số dư cần thanh toán. Quý khách có thể xem lại các đơn đã gọi.</p>
              <button type="button" onClick={() => setActiveTab('ORDERS')}>Xem đơn đã gọi</button>
            </div>
          ) : (
            /* CHỌN PHƯƠNG THỨC THANH TOÁN */
            <div className="payment-panel bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-900 text-sm">Chọn phương thức thanh toán</h3>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={selectedPaymentMethod === 'CASH'}
                  disabled={submitting}
                  onClick={() => setSelectedPaymentMethod('CASH')}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-2.5 ${
                    selectedPaymentMethod === 'CASH'
                      ? 'border-amber-600 bg-amber-50/60 text-amber-900'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <Banknote className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold text-xs">Tiền mặt tại bàn</div>
                    <div className="text-[10px] text-slate-500">Nhân viên nhận tiền tại bàn</div>
                  </div>
                </button>

                <button
                  type="button"
                  aria-pressed={selectedPaymentMethod === 'VIETQR'}
                  disabled={submitting}
                  onClick={() => {
                    setSelectedPaymentMethod('VIETQR');
                    handleGenerateVietQr();
                  }}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-2.5 ${
                    selectedPaymentMethod === 'VIETQR'
                      ? 'border-amber-600 bg-amber-50/60 text-amber-900'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <QrCode className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold text-xs">Chuyển khoản VietQR</div>
                    <div className="text-[10px] text-slate-500">Quét mã bằng ứng dụng ngân hàng</div>
                  </div>
                </button>
              </div>

              {/* PHƯƠNG THỨC 1: KHAI BÁO TIỀN MẶT (BƯỚC 1 TRONG QUY TRÌNH 3 BƯỚC) */}
              {selectedPaymentMethod === 'CASH' && (
                <form onSubmit={handleDeclareCashPayment} className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-xs space-y-1">
                    <div className="font-bold text-amber-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-700" />
                      Bạn đưa nhân viên bao nhiêu tiền?
                    </div>
                    <p className="text-amber-800">
                      Vui lòng chọn hoặc nhập số tiền mặt quý khách đưa để hệ thống tính sẵn tiền thừa
                      và thông báo nhân viên mang tiền thối ra bàn.
                    </p>
                  </div>

                  {/* Các nút chọn nhanh mệnh giá tiền Việt Nam */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Chọn nhanh mệnh giá tiền mặt khách đưa:
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {getSuggestedCashAmounts(bill.balanceDueVnd).map((amt) => (
                        <button
                          type="button"
                          key={amt}
                          aria-pressed={numericDeclaredCash === amt}
                          disabled={submitting}
                          onClick={() => { cashInputEdited.current = true; setDeclaredCashInput(String(amt)); }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                            numericDeclaredCash === amt
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {amt === bill.balanceDueVnd ? `Đưa đủ ${formatVnd(amt)}` : formatVnd(amt)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="declared-cash" className="block text-xs font-semibold text-slate-700 mb-1">
                      Số tiền bạn đưa (đ):
                    </label>
                    <input
                      id="declared-cash"
                      inputMode="numeric"
                      type="number"
                      step="1"
                      min={bill.balanceDueVnd}
                      disabled={submitting}
                      aria-invalid={!cashAmountValid}
                      aria-describedby="cash-amount-help"
                      value={declaredCashInput}
                      onChange={(e) => { cashInputEdited.current = true; setDeclaredCashInput(e.target.value); }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold text-base text-slate-900"
                      required
                    />
                    <p id="cash-amount-help" className={`cash-amount-help ${cashAmountValid ? '' : 'cash-amount-error'}`}>
                      {cashAmountValid ? 'Nhập số nguyên VND. Không cần dấu chấm hoặc dấu phẩy.' : `Vui lòng nhập số nguyên VND từ ${formatVnd(bill.balanceDueVnd)} trở lên.`}
                    </p>
                  </div>

                  {/* Bảng đối chiếu Số tiền hóa đơn - Tiền khách đưa - Tiền thừa dự kiến */}
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Số tiền hóa đơn cần thanh toán:</span>
                      <span className="font-bold text-slate-900">{formatVnd(bill.balanceDueVnd)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Số tiền mặt quý khách khai báo đưa:</span>
                      <span className="font-bold text-amber-700">{cashAmountValid ? formatVnd(numericDeclaredCash) : 'Chưa hợp lệ'}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm font-extrabold text-emerald-700">
                      <span>Tiền thừa nhân viên cần thối lại:</span>
                      <span>{cashAmountValid ? formatVnd(expectedChangePreviewVnd) : '—'}</span>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={submitting}
                      checked={handoverChecked}
                      onChange={(e) => setHandoverChecked(e.target.checked)}
                      className="rounded text-amber-600"
                    />
                    <span>Tôi xác nhận đưa số tiền mặt này cho nhân viên phục vụ/thu ngân</span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting || !cashAmountValid}
                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white font-bold text-sm shadow-md"
                  >
                    {submitting
                      ? 'Đang gửi khai báo...'
                      : cashAmountValid ? `Xác nhận khai báo đưa ${formatVnd(numericDeclaredCash)}` : 'Kiểm tra số tiền khai báo'}
                  </button>

                  {/* Hiển thị trạng thái khai báo hiện tại (TUYỆT ĐỐI RÕ RÀNG LÀ ĐANG CHỜ NHÂN VIÊN XÁC NHẬN) */}
                  {latestCashDecl && (
                    <div role="status" className={`cash-declaration-status mt-3 p-3.5 rounded-xl border-2 text-xs space-y-1.5 ${cashDeclarationPending ? 'bg-amber-50 border-amber-400' : 'bg-slate-50 border-slate-200'}`}>
                      <div className="font-extrabold text-amber-900 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-amber-700" />
                        {cashDeclarationPending
                          ? 'Chưa hoàn tất · Đang chờ nhân viên xác nhận thu tiền'
                          : CASH_DECLARATION_STATUS_LABELS_VI[latestCashDecl.status] || latestCashDecl.status}
                      </div>
                      <div className="text-amber-800">
                        Tình trạng nhận tiền:{' '}
                        <strong>
                          {CASH_DECLARATION_STATUS_LABELS_VI[latestCashDecl.status] ||
                            latestCashDecl.status}
                        </strong>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Hóa đơn</div>
                          <div className="font-bold text-slate-900">
                            {formatVnd(latestCashDecl.billAmountSnapshotVnd)}
                          </div>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Bạn đã báo đưa</div>
                          <div className="font-bold text-amber-700">
                            {formatVnd(latestCashDecl.declaredCashTenderedVnd)}
                          </div>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-amber-200">
                          <div className="text-[10px] text-slate-500">Tiền thừa dự kiến</div>
                          <div className="font-bold text-emerald-700">
                            {formatVnd(latestCashDecl.expectedChangeVnd)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </form>
              )}

              {/* PHƯƠNG THỨC 2: CHUYỂN KHOẢN VIETQR */}
              {selectedPaymentMethod === 'VIETQR' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 text-center">
                  {latestBankTransfer ? (
                    <div className="space-y-3">
                      <div className="qr-preview bg-slate-50 p-4 rounded-2xl border border-slate-200 inline-block mx-auto">
                        {latestBankTransfer.qrDataUrl && bankTransferPending ? (
                          <img
                            src={latestBankTransfer.qrDataUrl}
                            alt="Mã thanh toán VietQR"
                            className="w-56 h-56 mx-auto rounded-lg bg-white p-2 border border-slate-200"
                          />
                        ) : (
                          <div className="qr-unavailable text-sm text-slate-600">
                            <QrCode size={40} aria-hidden="true" />
                            <p>{bankTransferPending ? 'Tải lại mã để tiếp tục thanh toán.' : 'Mã này không còn ở trạng thái chờ chuyển khoản.'}</p>
                            <button type="button" disabled={submitting} onClick={handleGenerateVietQr} className="px-4 py-2 rounded-xl bg-amber-600 text-white font-semibold">
                              {submitting ? 'Đang tải mã…' : 'Tải mã thanh toán'}
                            </button>
                          </div>
                        )}
                        <div className="text-xs font-bold text-slate-800 mt-2">
                          Quét mã bằng ứng dụng ngân hàng
                        </div>
                      </div>

                      {bankTransferPending ? <>
                      <dl className="bank-details">
                        <div>
                          <dt>Ngân hàng thụ hưởng</dt>
                          <dd>
                            {latestBankTransfer.bankShortName || latestBankTransfer.bankBin}
                          </dd>
                        </div>
                        <div>
                          <dt>Số tài khoản</dt>
                          <dd className="copyable-value"><span>{latestBankTransfer.accountNumber}</span>
                            <button type="button" aria-label="Sao chép số tài khoản" onClick={() => copyPaymentValue(latestBankTransfer.accountNumber, 'số tài khoản')}><Copy size={16} aria-hidden="true" /></button>
                          </dd>
                        </div>
                        <div>
                          <dt>Chủ tài khoản</dt>
                          <dd>
                            {latestBankTransfer.accountHolderName}
                          </dd>
                        </div>
                        <div>
                          <dt>Số tiền chính xác</dt>
                          <dd className="bank-amount">
                            {formatVnd(latestBankTransfer.expectedAmountVnd)}
                          </dd>
                        </div>
                        <div>
                          <dt>Nội dung chuyển khoản</dt>
                          <dd className="copyable-value"><span>{latestBankTransfer.paymentReference}</span>
                            <button type="button" aria-label="Sao chép nội dung chuyển khoản" onClick={() => copyPaymentValue(latestBankTransfer.paymentReference, 'nội dung chuyển khoản')}><Copy size={16} aria-hidden="true" /></button>
                          </dd>
                        </div>
                        <div role="status">
                          <dt>Trạng thái xác thực</dt>
                          <dd>
                            {BANK_TRANSFER_STATUS_LABELS_VI[latestBankTransfer.status] ||
                              latestBankTransfer.status}
                          </dd>
                        </div>
                      </dl>

                      <button
                        type="button"
                        onClick={() => handleClaimBankTransferred(latestBankTransfer.id)}
                        disabled={submitting || latestBankTransfer.status !== BANK_TRANSFER_STATUS.PENDING_VERIFICATION}
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md"
                      >
                        {latestBankTransfer.status === BANK_TRANSFER_STATUS.CUSTOMER_CLAIMED_TRANSFERRED
                          ? 'Đã báo chuyển khoản · Chờ xác thực'
                          : 'Tôi đã hoàn tất chuyển khoản trên App Ngân hàng'}
                      </button>
                      <p className="text-[11px] text-slate-500">
                        Nhân viên sẽ xác nhận sau khi kiểm tra tiền đã vào tài khoản.
                      </p>
                      </> : (
                        <div className="qr-unavailable text-sm text-slate-600" role="status">
                          <strong>{BANK_TRANSFER_STATUS_LABELS_VI[latestBankTransfer.status] || latestBankTransfer.status}</strong>
                          <p>Thông tin của lần thanh toán trước không còn dùng để chuyển khoản. Vui lòng tải mã mới nếu hóa đơn còn số dư cần thanh toán.</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGenerateVietQr}
                      disabled={submitting}
                      className="px-4 py-2.5 rounded-xl bg-amber-600 text-white font-bold text-xs"
                    >
                      {submitting ? 'Đang tạo mã thanh toán…' : 'Tạo mã thanh toán VietQR'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'BILL' && !bill && (
        <div ref={activePanelRef} id="customer-panel" tabIndex={-1} aria-label="Chưa có hóa đơn" className="customer-panel menu-empty m-4">
          <Receipt size={32} aria-hidden="true" />
          <h2>Chưa có hóa đơn để thanh toán</h2>
          <p>Quý khách có thể chọn món và xem lại các món đã gọi tại đây.</p>
          <button onClick={() => setActiveTab('MENU')}>Xem thực đơn</button>
        </div>
      )}

      <dialog
        ref={menuDialogRef}
        className="menu-detail-dialog"
        aria-labelledby="menu-detail-title"
        aria-describedby="menu-detail-description"
        onClose={() => setSelectedMenuItemId(null)}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
            event.currentTarget.close();
          }
        }}
      >
        {selectedMenuItem && (
          <>
            <button type="button" className="menu-detail-close" aria-label="Đóng chi tiết món" onClick={() => menuDialogRef.current?.close()} autoFocus>
              <X size={20} aria-hidden="true" />
            </button>
            <img
              className="menu-detail-photo"
              src={selectedMenuItem.imageUrl || '/food-placeholder.svg'}
              alt={selectedMenuItem.nameVi}
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/food-placeholder.svg'; }}
            />
            <div className="menu-detail-content">
              <span className="eyebrow">{menuData.categories.find((category) => category.id === selectedMenuItem.categoryId)?.nameVi || 'THỰC ĐƠN TẠI BÀN'}</span>
              <h2 id="menu-detail-title">{selectedMenuItem.nameVi}</h2>
              <p id="menu-detail-description">{selectedMenuItem.descriptionVi || 'Quý khách có thể ghi chú yêu cầu riêng trong giỏ hàng.'}</p>
              <div className="menu-detail-meta">
                <span className={`menu-detail-availability ${selectedMenuItem.availabilityStatus === MENU_AVAILABILITY.AVAILABLE ? '' : 'unavailable'}`}>
                  {MENU_AVAILABILITY_LABELS_VI[selectedMenuItem.availabilityStatus] || selectedMenuItem.availabilityStatus}
                </span>
                {selectedMenuItem.prepTimeMinutes > 0 && <span><Clock size={15} aria-hidden="true" /> Chuẩn bị dự kiến {selectedMenuItem.prepTimeMinutes} phút</span>}
              </div>
              <div className="menu-detail-actions">
                <strong>{formatVnd(selectedMenuItem.priceVnd)}</strong>
                {selectedItemInCart ? (
                  <div className="quantity-control" role="group" aria-label={`Số lượng ${selectedMenuItem.nameVi} trong chi tiết món`}>
                    <button type="button" disabled={submitting} aria-label="Giảm số lượng món đang xem" onClick={() => updateCartQty(selectedMenuItem.id, -1)}><Minus size={18} aria-hidden="true" /></button>
                    <output aria-live="polite">{selectedItemInCart.quantity}</output>
                    <button type="button" disabled={submitting || isOrderingBlocked || selectedItemInCart.quantity >= MAX_ITEM_QUANTITY || selectedMenuItem.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE} aria-label="Tăng số lượng món đang xem" onClick={() => updateCartQty(selectedMenuItem.id, 1)}><Plus size={18} aria-hidden="true" /></button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="menu-detail-add"
                    disabled={submitting || isOrderingBlocked || selectedMenuItem.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE}
                    onClick={() => addToCart(selectedMenuItem)}
                  >
                    <Plus size={18} aria-hidden="true" />
                    {selectedMenuItem.availabilityStatus === MENU_AVAILABILITY.AVAILABLE ? 'Thêm vào giỏ' : 'Món hiện không khả dụng'}
                  </button>
                )}
              </div>
              {selectedItemInCart && <p className="menu-detail-selected" role="status">Đã chọn {selectedItemInCart.quantity} món · Có thể thêm ghi chú trong giỏ hàng.</p>}
              {isSessionFinished
                ? <p className="menu-detail-selected">Bàn đã kết thúc phục vụ. Vui lòng nhờ nhân viên hỗ trợ phiên mới để gọi thêm món.</p>
                : isBillLocked && <p className="menu-detail-selected">Hóa đơn đang chờ thanh toán. Vui lòng mở khóa để gọi thêm món.</p>}
            </div>
          </>
        )}
      </dialog>

    </main>
  );
}
