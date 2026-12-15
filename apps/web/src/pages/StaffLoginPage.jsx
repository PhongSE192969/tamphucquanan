// ============================================================================
// TRANG ĐĂNG NHẬP NHÂN VIÊN, BẾP, QUẢN LÝ & CHỦ NHÀ HÀNG (100% TIẾNG VIỆT)
// ============================================================================

import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Lock, User, ShieldCheck, ArrowRight, Eye, EyeOff, LoaderCircle, Heart, KeyRound } from 'lucide-react';
import PublicHeader from '../components/PublicHeader.jsx';
import { ROLE_LABELS_VI } from '@qr-restaurant/shared';
import { apiRequest, setStoredStaffAuth } from '../api/client.js';

const DEMO_ACCOUNTS = [
  { username: 'chuquan', password: 'Owner@123', role: 'OWNER', label: 'Chủ nhà hàng (Toàn quyền + Đổi TK Ngân hàng)' },
  { username: 'quanly', password: 'Manager@123', role: 'MANAGER', label: 'Quản lý (Thực đơn, Ca, Duyệt đối soát & VietQR)' },
  { username: 'thungan', password: 'Cashier@123', role: 'CASHIER_STAFF', label: 'Thu ngân / Phục vụ (Xác nhận bàn, Thu tiền mặt)' },
  { username: 'bep', password: 'Kitchen@123', role: 'KITCHEN_STAFF', label: 'Bếp trưởng (Màn hình KDS chế biến & Báo hết món)' },
];

const isUiPreview = import.meta.env.VITE_UI_PREVIEW === 'true';

export default function StaffLoginPage({ onLoginSuccess }) {
  const [username, setUsername] = useState(isUiPreview ? 'chuquan' : '');
  const [password, setPassword] = useState(isUiPreview ? 'Owner@123' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Đăng nhập hệ thống · Tâm Phúc';
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = previousTitle; };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      setStoredStaffAuth(res.token, res.user);
      if (onLoginSuccess) onLoginSuccess(res.user);
      navigate('/admin');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (acc) => {
    setUsername(acc.username);
    setPassword(acc.password);
    setError('');
  };

  return (
    <div className="tp-public tp-login">
      <a className="tp-skip-link" href="#login-form">Đến form đăng nhập</a>
      <PublicHeader compact />
      <main className="tp-login-main">
        <section className="tp-login-welcome" aria-labelledby="login-story-title">
          <span className="tp-eyebrow">TỪ GIAN BẾP ĐẾN BÀN ĂN</span>
          <h2 id="login-story-title">Bữa ngon bắt đầu<br />từ <em>người tận tâm.</em></h2>
          <p>Một không gian chung để chăm chút từng món ăn, từng lượt phục vụ và từng bữa vui bên nhau.</p>
          <div className="tp-login-photo">
            <img src="/images/vietnamese-table.jpg" width="1536" height="1024" alt="Mâm cơm Việt với những món ăn thân quen" decoding="async" />
            <span><Heart size={16} /> Mỗi bữa ăn, một niềm vui.</span>
          </div>
        </section>
        <section className="tp-auth-card" aria-labelledby="login-title">
          <span className="tp-auth-icon"><KeyRound size={24} aria-hidden="true" /></span>
          <span className="tp-eyebrow">KHÔNG GIAN NHÂN VIÊN</span>
          <h1 id="login-title">Chào mừng<br />bạn trở lại.</h1>
          <p className="tp-auth-description">Đăng nhập để cùng Tâm Phúc chuẩn bị những bữa ăn thật trọn vẹn.</p>
          {error && <div role="alert" className="tp-auth-error">{error}</div>}
          <form id="login-form" tabIndex={-1} onSubmit={handleSubmit} aria-busy={loading}>
            <div>
              <label htmlFor="staff-username">Tên đăng nhập</label>
              <div className="tp-auth-field">
                <User aria-hidden="true" />
                <input id="staff-username" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} disabled={loading} onChange={(event) => setUsername(event.target.value)} placeholder="Nhập tên đăng nhập của bạn" required />
              </div>
            </div>
            <div>
              <label htmlFor="staff-password">Mật khẩu</label>
              <div className="tp-auth-field">
                <Lock aria-hidden="true" />
                <input id="staff-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} disabled={loading} onChange={(event) => setPassword(event.target.value)} placeholder="Nhập mật khẩu" required />
                <button type="button" aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
            </div>
            <button type="submit" disabled={loading} className="tp-button tp-button-primary tp-auth-submit">
              {loading ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : null}
              {loading ? 'Đang xác thực…' : 'Đăng nhập hệ thống'}
              {!loading && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
          {isUiPreview && <details className="tp-auth-preview">
            <summary>Trải nghiệm tài khoản mẫu</summary>
            <div>{DEMO_ACCOUNTS.map((account) => <button key={account.username} type="button" disabled={loading} aria-pressed={username === account.username} onClick={() => quickFill(account)}>{ROLE_LABELS_VI[account.role]} · {account.username}</button>)}</div>
          </details>}
          <p className="tp-auth-note"><ShieldCheck size={15} aria-hidden="true" />Tài khoản dành cho đội ngũ nhà hàng, được cấp bởi Chủ quán hoặc Quản lý.</p>
        </section>
      </main>
      <footer className="tp-login-footer"><span>© {new Date().getFullYear()} Tâm Phúc · Bữa ngon, thêm gắn kết.</span><Link to="/">Ghé thăm trang chủ <ArrowRight size={13} /></Link></footer>
    </div>
  );
}
