import React, { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Menu, X } from 'lucide-react';

export function BrandMark({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M7 25h34c-1.4 10-7.4 15-17 15S8.4 35 7 25Z" fill="currentColor" />
      <path d="M14 43h20M5 25h38" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M17 19c-5-5 5-6 0-12m8 12c-5-5 5-8 0-14m8 14c-5-5 5-6 0-12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M17 30c2 3 5 4 8 4" stroke="#fffdf5" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function PublicHeader({ compact = false }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const toggleRef = useRef(null);
  const closeMenu = () => setOpen(false);

  return (
    <header className={`tp-header ${compact ? 'is-compact' : ''}`} onKeyDown={(event) => {
      if (open && event.key === 'Escape') { closeMenu(); toggleRef.current?.focus(); }
    }}>
      <div className="tp-nav-shell">
        <a href="/" className="tp-brand" aria-label="Tâm Phúc — Trang chủ">
          <span className="tp-brand-mark"><BrandMark /></span>
          <span>tâm phúc<small>BẾP VIỆT · ẤM TÌNH THÂN</small></span>
        </a>
        {!compact && (
          <nav className="tp-desktop-nav" aria-label="Điều hướng chính">
            <a href="/#cau-chuyen">Câu chuyện</a>
            <a href="/#thuc-don">Thực đơn</a>
            <a href="/#cach-goi-mon">Cách gọi món</a>
          </nav>
        )}
        <div className="tp-header-actions">
          {compact ? <Link to="/" className="tp-home-link"><ArrowLeft size={17} /> Về trang chủ</Link>
            : <Link to="/login" className="tp-button tp-button-small tp-button-primary">Đăng nhập <ArrowUpRight size={18} /></Link>}
          {!compact && <button ref={toggleRef} type="button" className="tp-menu-toggle" aria-label={open ? 'Đóng điều hướng' : 'Mở điều hướng'} aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
            {open ? <X size={22} /> : <Menu size={22} />}
          </button>}
        </div>
      </div>
      {!compact && (
        <nav id={menuId} hidden={!open} className="tp-mobile-nav" aria-label="Điều hướng trên điện thoại">
          <a href="/#cau-chuyen" onClick={closeMenu}>Câu chuyện <ArrowUpRight size={18} /></a>
          <a href="/#thuc-don" onClick={closeMenu}>Thực đơn <ArrowUpRight size={18} /></a>
          <a href="/#cach-goi-mon" onClick={closeMenu}>Cách gọi món <ArrowUpRight size={18} /></a>
        </nav>
      )}
    </header>
  );
}
