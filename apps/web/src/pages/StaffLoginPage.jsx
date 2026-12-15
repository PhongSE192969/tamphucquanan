// ============================================================================
// TRANG ĐĂNG NHẬP NHÂN VIÊN, BẾP, QUẢN LÝ & CHỦ NHÀ HÀNG (100% TIẾNG VIỆT)
// ============================================================================

import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Utensils, Lock, User, QrCode, ShieldCheck, ArrowRight, Eye, EyeOff, ChevronDown, LoaderCircle } from 'lucide-react';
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
    <main className="login-page min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-amber-950 flex items-center justify-center p-4">
      <div className="login-shell max-w-4xl w-full grid md:grid-cols-2 bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Cột phải: Form đăng nhập nhân viên */}
        <div className="login-form p-8 space-y-5">
          <div className="login-mobile-brand" aria-hidden="true">
            <span><Utensils size={20} /></span>
            <div>TÂM PHÚC<small>SMART RESTAURANT</small></div>
          </div>
          <div>
            <span className="eyebrow">KHÔNG GIAN NHÂN VIÊN</span>
            <h1 className="text-xl font-extrabold text-slate-900">
              Chào mừng trở lại
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Dành cho Chủ quán, Quản lý, Thu ngân, Phục vụ và Nhân viên Bếp
            </p>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
            <div>
              <label htmlFor="staff-username" className="block text-xs font-bold text-slate-700 mb-1">
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="staff-username"
                  name="username"
                  disabled={loading}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-amber-600 focus:outline-none"
                  placeholder="Nhập tên đăng nhập..."
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="staff-password" className="block text-xs font-bold text-slate-700 mb-1">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="staff-password"
                  name="password"
                  disabled={loading}
                  autoComplete="current-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-amber-600 focus:outline-none"
                  placeholder="Nhập mật khẩu..."
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow-md transition"
            >
              {loading ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
              {loading ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}
            </button>
          </form>

          {/* Chọn nhanh tài khoản mẫu kiểm thử theo từng vai trò */}
          {isUiPreview && <details className="demo-accounts pt-4 border-t border-slate-100 space-y-2">
            <summary>
              <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
              <span>Trải nghiệm tài khoản mẫu<small>4 vai trò vận hành</small></span>
              <ChevronDown size={16} className="demo-chevron" aria-hidden="true" />
            </summary>
            <p className="demo-description">Chọn vai trò để điền thông tin đăng nhập mẫu.</p>
            <div className="space-y-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  disabled={loading}
                  aria-pressed={username === acc.username}
                  onClick={() => quickFill(acc)}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs transition flex items-center justify-between ${
                    username === acc.username
                      ? 'border-amber-600 bg-amber-50/70 text-amber-950 font-semibold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div>
                    <span className="font-bold">{ROLE_LABELS_VI[acc.role]}</span>{' '}
                    <span className="text-slate-500">({acc.username})</span>
                    <div className="text-[11px] text-slate-500">{acc.label}</div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 bg-white border border-slate-200 rounded-md font-mono">
                    Chọn
                  </span>
                </button>
              ))}
            </div>
          </details>}
        </div>

        {/* Cột trái: Giới thiệu hệ thống & Truy cập nhanh QR Khách hàng */}
        <div className="login-story bg-gradient-to-br from-amber-700 to-orange-800 text-white p-8 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 bg-white/15 px-3 py-1.5 rounded-full text-xs font-semibold">
              <Utensils className="w-4 h-4 text-amber-200" />
              <span>TÂM PHÚC · SMART RESTAURANT</span>
            </div>
            <h2 className="text-2xl font-extrabold leading-tight">
              <span>Trọn vị bữa ăn.</span>
              <span>Vẹn toàn phục vụ.</span>
            </h2>
            <p className="text-xs text-amber-100 leading-relaxed">
              Từ món ngon trên bàn đến từng ca làm việc, mọi trải nghiệm đều được kết nối trong một không gian vận hành thuận tiện và minh bạch.
            </p>
            <div className="login-story-seal" aria-hidden="true">
              <Utensils />
              <span>Từ tâm phục vụ</span>
              <span>Trọn vẹn mỗi ngày</span>
            </div>
          </div>

          {isUiPreview ? <div className="space-y-3 pt-6 border-t border-white/20 mt-6">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">
              Trải nghiệm giao diện khách quét QR tại bàn:
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/m/table/A01?k=qrtok_a01_8f9e2d1c"
                className="p-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold flex items-center justify-between transition"
              >
                <span className="flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-amber-200" />
                  Khám phá bàn A01
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/m/table/A02?k=qrtok_a02_7b6a5c4d"
                className="p-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold flex items-center justify-between transition"
              >
                <span className="flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-amber-200" />
                  Khám phá bàn A02
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div> : <div className="space-y-3 pt-6 border-t border-white/20 mt-6">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">
              <QrCode className="inline-block w-4 h-4 mr-2" aria-hidden="true" />
              Kết nối bàn ăn với gian bếp
            </div>
            <p>Khách quét mã QR tại bàn để gọi món và theo dõi đơn. Tạo và in mã QR cho từng bàn trong khu vực quản lý.</p>
          </div>}
        </div>

      </div>
    </main>
  );
}
