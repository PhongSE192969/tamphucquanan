import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight, LogOut, Menu, RefreshCw, X } from 'lucide-react';
import { ROLES, ROLE_LABELS_VI } from '@qr-restaurant/shared';
import { displayDate, shiftName } from '../utils/display.js';
import { BrandMark } from './PublicHeader.jsx';

export default function StaffWorkspace({ user, items, activeSection, onNavigate, activeShift, refreshing, lastUpdated, onRefresh, onLogout, customerTable, children }) {
  const [expanded, setExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const dialogRef = useRef(null);
  const toggleRef = useRef(null);
  const mainRef = useRef(null);
  const activeLabel = items.find((item) => item.id === activeSection)?.label || 'Vận hành';
  const isKitchen = user.roleCode === ROLES.KITCHEN_STAFF;

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${activeLabel} · Tâm Phúc`;
    return () => { document.title = previousTitle; };
  }, [activeLabel]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const update = () => { setNarrow(media.matches); setMobileOpen(false); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (mobileOpen && !dialog.open) dialog.showModal();
    if (!mobileOpen && dialog.open) dialog.close();
  }, [mobileOpen]);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [activeSection]);

  const navigate = (id) => { onNavigate(id); setMobileOpen(false); };
  const menu = (mobile = false) => (
    <>
      <div className="staff-sidebar-heading">
        <span>QUẢN LÝ NHÀ HÀNG</span>
        {mobile && <button type="button" className="staff-icon-button" onClick={() => setMobileOpen(false)} aria-label="Đóng menu"><X size={20} /></button>}
      </div>
      <nav className="staff-navigation" aria-label={mobile ? 'Menu vận hành trên điện thoại' : 'Menu vận hành'}>
        {items.map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} title={label} aria-current={id === activeSection ? 'page' : undefined} onClick={() => navigate(id)}>
            <Icon size={20} aria-hidden="true" /><span>{label}</span><ChevronRight size={14} className="staff-nav-indicator" aria-hidden="true" />
          </button>
        ))}
      </nav>
      {mobile && <div className="staff-menu-user"><strong>{user.fullName}</strong><span>{ROLE_LABELS_VI[user.roleCode]} · {user.username}</span></div>}
      <div className="staff-sidebar-footer">
        <div className={`staff-shift-dot ${activeShift || isKitchen ? 'is-active' : ''}`} />
        <div>
          <strong>{isKitchen ? 'Khu vực bếp' : activeShift ? 'Đang trong ca' : 'Chưa mở ca làm việc'}</strong>
          <small>{isKitchen ? 'Theo dõi tiến độ từng bàn' : activeShift ? `${shiftName(activeShift)} · ${displayDate(activeShift.operatingDate)}` : 'Chọn Mở ca để bắt đầu'}</small>
        </div>
      </div>
      {!mobile && <button type="button" className="staff-sidebar-collapse" onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Thu gọn menu' : 'Mở rộng menu'}>{expanded ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}<span>Thu gọn menu</span></button>}
    </>
  );

  return (
    <div className={`staff-page ${expanded ? 'is-menu-expanded' : 'is-menu-collapsed'}`}>
      <a className="staff-skip-link" href="#staff-content">Đến nội dung chính</a>
      <header className="staff-header">
        <button ref={toggleRef} type="button" className="staff-menu-toggle" aria-controls={narrow ? 'staff-mobile-menu' : 'staff-desktop-menu'} aria-expanded={narrow ? mobileOpen : expanded} aria-label={(narrow ? mobileOpen : expanded) ? 'Đóng menu' : 'Mở menu'} onClick={() => narrow ? setMobileOpen(!mobileOpen) : setExpanded(!expanded)}><Menu size={20} /><span>Menu</span></button>
        <Link to="/" className="staff-brand" aria-label="Tâm Phúc — Trang chủ">
          <span className="staff-brand-mark"><BrandMark /></span><span>tâm phúc<small>BẾP VIỆT · ẤM TÌNH THÂN</small></span>
        </Link>
        <div className="staff-header-context"><span>NHÀ HÀNG TÂM PHÚC</span><strong>{ROLE_LABELS_VI[user.roleCode]}</strong></div>
        <div className="staff-header-actions">
          {customerTable && <Link className="staff-customer-link" to={`/m/table/${customerTable.tableCode}?k=${customerTable.qrSecretToken}`} target="_blank" rel="noopener noreferrer">Trang khách<ArrowUpRight size={15} /></Link>}
          <button type="button" className="staff-icon-button" onClick={onRefresh} disabled={refreshing} aria-label="Làm mới dữ liệu" title={lastUpdated ? `Cập nhật ${lastUpdated.toLocaleTimeString('vi-VN')}` : 'Làm mới dữ liệu'}><RefreshCw size={18} className={refreshing ? 'staff-spin' : ''} /></button>
          <div className="staff-user"><span className="staff-user-avatar">{user.fullName?.trim().split(/\s+/).slice(-1)[0]?.slice(0, 1)}</span><span><strong>{user.fullName}</strong><small>{user.username}</small></span></div>
          <button type="button" className="staff-icon-button staff-logout" onClick={onLogout} aria-label="Đăng xuất" title="Đăng xuất"><LogOut size={18} /></button>

        </div>
      </header>
      <div className="staff-body">
        <aside id="staff-desktop-menu" className="staff-sidebar">{menu()}</aside>
        <main ref={mainRef} id="staff-content" className="staff-main" tabIndex={-1}>{children}</main>
      </div>
      <dialog ref={dialogRef} id="staff-mobile-menu" className="staff-menu-dialog" aria-label="Menu vận hành" onCancel={() => setMobileOpen(false)} onClose={() => { setMobileOpen(false); if (narrow) toggleRef.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget && event.clientX > event.currentTarget.getBoundingClientRect().right) setMobileOpen(false); }}>{menu(true)}</dialog>
    </div>
  );
}
