import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChefHat, Heart, Leaf, LoaderCircle, MapPin, Phone, QrCode, RefreshCw, Sparkles, Utensils } from 'lucide-react';
import { formatVnd, MENU_AVAILABILITY } from '@qr-restaurant/shared';
import PublicHeader, { BrandMark } from '../components/PublicHeader.jsx';
import { apiRequest } from '../api/client.js';

const STEPS = [
  { icon: QrCode, title: 'Quét mã, mở thực đơn', text: 'Dùng camera điện thoại quét mã QR trên bàn. Không cần cài ứng dụng hay tạo tài khoản.' },
  { icon: Utensils, title: 'Chọn món theo ý bạn', text: 'Thêm món yêu thích, ghi chú khẩu vị rồi gửi đến bếp. Gọi thêm ngay khi bạn muốn.' },
  { icon: Check, title: 'Thảnh thơi dùng bữa', text: 'Theo dõi đơn và thanh toán bằng tiền mặt hoặc VietQR. Nhân viên sẽ xác nhận khi nhận đủ tiền.' },
];

export default function LandingPage() {
  const [menu, setMenu] = useState({ restaurant: null, categories: [], items: [] });
  const [status, setStatus] = useState('loading');
  const [reload, setReload] = useState(0);
  const [category, setCategory] = useState('ALL');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Tâm Phúc · Bữa ngon, thêm gắn kết';
    if (!window.location.hash) window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = previousTitle; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    apiRequest('/customer/menu', { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setMenu(data);
      setStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [reload]);

  const filteredItems = menu.items.filter((item) => category === 'ALL' || item.categoryId === category);
  const visibleItems = expanded ? filteredItems : filteredItems.slice(0, 6);

  return (
    <div className="tp-public tp-landing">
      <a className="tp-skip-link" href="#main-content">Bỏ qua điều hướng</a>
      <PublicHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="tp-hero" aria-labelledby="hero-title">
          <div className="tp-hero-orbit" aria-hidden="true" />
          <div className="tp-container tp-hero-grid">
            <div className="tp-hero-copy">
              <span className="tp-eyebrow"><span /> TÂM PHÚC · MỜI BẠN DÙNG BỮA</span>
              <h1 id="hero-title">Ngon như cơm nhà.<br /><em>Vui như có nhau.</em></h1>
              <p>Có những bữa ăn ngon hơn vì được ngồi cùng nhau. Chọn món mình thích, kể nhau nghe vài chuyện và để Tâm Phúc lo phần còn lại.</p>
              <div className="tp-hero-actions">
                <a className="tp-button tp-button-primary" href="#thuc-don">Hôm nay ăn gì? <ArrowUpRight size={21} /></a>
                <a className="tp-text-link" href="#cau-chuyen">Chuyện của Tâm Phúc <ArrowRight size={18} /></a>
              </div>
              <div className="tp-hero-note"><span><Heart size={19} /></span> Một bữa ngon. Một khoảng thời gian thật vui.</div>
            </div>
            <div className="tp-hero-visual">
              <div className="tp-hero-photo"><img src="/images/vietnamese-table.jpg" width="1536" height="1024" alt="Bữa cơm Việt ấm áp với cá kho tộ, rau xanh và cơm trắng" fetchPriority="high" /></div>
              <div className="tp-photo-chip tp-photo-chip-top"><span><Leaf size={22} /></span><div>Vị Việt thân quen<small>Ấm lòng từ những điều giản dị</small></div></div>
              <div className="tp-photo-chip tp-photo-chip-bottom"><span><QrCode size={23} /></span><div>Gọi món thật dễ<small>Quét QR ngay tại bàn</small></div><ArrowUpRight size={19} /></div>
              <span className="tp-sunburst" aria-hidden="true"><Sparkles /></span>
              <span className="tp-photo-scribble" aria-hidden="true">Thêm chút ngon,<br />thêm chút vui!</span>
            </div>
          </div>
          <a href="#cau-chuyen" className="tp-scroll-cue"><ArrowDown size={17} /> Còn nhiều điều ngon ở phía dưới</a>
          <svg className="tp-wave" viewBox="0 0 1440 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32C180 74 340 4 540 30S900 66 1100 28S1320 12 1440 30V70H0Z" /></svg>
        </section>

        <section className="tp-values" aria-label="Trải nghiệm tại Tâm Phúc">
          <div className="tp-container tp-values-row">
            <span><Leaf /> Vị Việt gần gũi</span><i aria-hidden="true">✳</i>
            <span><Heart /> Dùng bữa cùng nhau</span><i aria-hidden="true">✳</i>
            <span><ChefHat /> Ghi chú theo khẩu vị</span><i aria-hidden="true">✳</i>
            <span><QrCode /> Gọi món tại bàn</span>
          </div>
        </section>

        <section id="cau-chuyen" className="tp-container tp-story" aria-labelledby="story-title">
          <figure className="tp-story-photo">
            <img src="/images/fresh-rolls.jpg" width="1122" height="1402" alt="Gỏi cuốn tươi với tôm, rau thơm và chén nước chấm" loading="lazy" decoding="async" />
            <figcaption><Heart size={20} /> Từ tâm mà nấu. Vì nhau mà ngon.</figcaption>
          </figure>
          <div className="tp-story-copy">
            <span className="tp-eyebrow">CHUYỆN BÊN MÂM CƠM</span>
            <h2 id="story-title">Một chút thân quen.<br /><em>Một bữa thật ấm.</em></h2>
            <p>Đôi khi, điều mình cần chỉ là một món ăn hợp ý và một chỗ ngồi bên người thương. Tâm Phúc dành chỗ cho những điều giản dị ấy.</p>
            <div className="tp-story-points">
              <div><span><Utensils /></span><div><h3>Món quen, chọn theo ý thích</h3><p>Tìm một hương vị gần gũi cho bữa trưa, bữa tối hay những lần gặp nhau.</p></div></div>
              <div><span><ChefHat /></span><div><h3>Khẩu vị của bạn, bếp lắng nghe</h3><p>Ít cay, bớt hành hay để riêng nước chấm? Thêm ghi chú cho bếp khi gọi món.</p></div></div>
            </div>
            <a href="#thuc-don" className="tp-text-link">Cùng xem thực đơn nhé <ArrowRight size={19} /></a>
          </div>
        </section>

        <section id="thuc-don" className="tp-menu-section" aria-labelledby="public-menu-title">
          <div className="tp-container">
            <div className="tp-section-heading">
              <div><span className="tp-eyebrow">MỖI NGƯỜI MỘT MÓN, CẢ BÀN CÙNG VUI</span><h2 id="public-menu-title">Bữa này, <em>mình ăn gì?</em></h2></div>
              <p>Chọn chút gì ngon cho hôm nay.<br />Quét mã QR tại bàn khi bạn sẵn sàng gọi món.</p>
            </div>
            {status === 'loading' ? <div className="tp-menu-loading" role="status"><LoaderCircle className="animate-spin" size={25} /><p>Đang mang thực đơn đến bạn…</p></div>
              : status === 'error' ? <div className="tp-menu-empty" role="status"><RefreshCw size={31} /><h3>Thực đơn chưa tải được</h3><p>Kết nối đang gián đoạn một chút. Bạn thử lại nhé.</p><button className="tp-button tp-button-soft" onClick={() => setReload((value) => value + 1)}>Tải lại thực đơn <RefreshCw size={17} /></button></div>
                : menu.items.length === 0 ? <div className="tp-menu-empty"><span className="tp-empty-bowl"><BrandMark /></span><h3>Bếp đang chuẩn bị thực đơn</h3><p>Những món ngon sẽ được cập nhật tại đây.<br />Quý khách có thể hỏi nhân viên để được gợi ý món hôm nay.</p></div>
                  : <>
                    <div className="tp-menu-filters" role="group" aria-label="Danh mục thực đơn">
                      {[{ id: 'ALL', nameVi: 'Tất cả món' }, ...menu.categories].map((item) => <button key={item.id} aria-pressed={category === item.id} onClick={() => { setCategory(item.id); setExpanded(false); }}>{item.nameVi}</button>)}
                    </div>
                    <div className="tp-public-menu-grid">
                      {visibleItems.map((item) => <article className="tp-dish-card" key={item.id}>
                        <div className="tp-dish-photo"><img src={item.imageUrl || '/food-placeholder.svg'} alt="" width="480" height="360" loading="lazy" decoding="async" onError={(event) => { if (!event.currentTarget.src.endsWith('/food-placeholder.svg')) event.currentTarget.src = '/food-placeholder.svg'; }} />
                          {item.availabilityStatus !== MENU_AVAILABILITY.AVAILABLE && <span>Tạm hết món</span>}
                        </div>
                        <div className="tp-dish-copy"><span>{menu.categories.find((entry) => entry.id === item.categoryId)?.nameVi}</span><h3>{item.nameVi}</h3><p>{item.descriptionVi}</p><strong>{formatVnd(item.priceVnd)}</strong></div>
                      </article>)}
                    </div>
                    {visibleItems.length === 0 && <p className="tp-category-empty" role="status">Danh mục này đang được bếp cập nhật món.</p>}
                    {!expanded && filteredItems.length > 6 && <button className="tp-button tp-button-soft tp-more-menu" onClick={() => setExpanded(true)}>Xem thêm {filteredItems.length - 6} món <ArrowDown size={18} /></button>}
                  </>}
          </div>
        </section>

        <section id="cach-goi-mon" className="tp-how" aria-labelledby="how-title">
          <svg className="tp-wave tp-wave-top" viewBox="0 0 1440 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32C180 74 340 4 540 30S900 66 1100 28S1320 12 1440 30V70H0Z" /></svg>
          <div className="tp-container">
            <div className="tp-how-heading"><span className="tp-eyebrow">GỌI MÓN NHẸ NHÀNG, DÙNG BỮA THẢNH THƠI</span><h2 id="how-title">Bạn cứ vui.<br /><em>Chuyện gọi món để thật đơn giản.</em></h2></div>
            <div className="tp-steps">{STEPS.map(({ icon: Icon, title, text }, index) => <article className="tp-step" key={title}><div className="tp-step-top"><span><Icon size={27} /></span><b>0{index + 1}</b></div><h3>{title}</h3><p>{text}</p></article>)}</div>
          </div>
        </section>

        <section className="tp-container tp-faq" aria-labelledby="faq-title">
          <div><span className="tp-eyebrow">MỘT CHÚT GIẢI ĐÁP</span><h2 id="faq-title">Để bữa ăn<br /><em>trọn vẹn hơn.</em></h2><p>Có điều gì cần giúp, bạn cứ gọi nhân viên tại bàn nhé.</p></div>
          <div className="tp-faq-list">
            <details><summary>Tôi có cần tạo tài khoản để gọi món?<span aria-hidden="true">+</span></summary><p>Không cần. Bạn chỉ cần quét mã QR trên bàn để xem thực đơn và gọi món trong phiên phục vụ của bàn mình.</p></details>
            <details><summary>Tôi muốn gọi thêm món thì sao?<span aria-hidden="true">+</span></summary><p>Bạn có thể trở lại thực đơn và gửi thêm một đợt gọi món. Nếu hóa đơn đang chờ thanh toán, hãy dùng nút gọi thêm món để mở khóa trước.</p></details>
            <details><summary>Khi nào thanh toán được xác nhận?<span aria-hidden="true">+</span></summary><p>Tiền mặt được nhân viên xác nhận sau khi thu tiền. Chuyển khoản VietQR cần được xác thực tiền vào tài khoản nhà hàng; thao tác báo đã chuyển chưa phải xác nhận thanh toán.</p></details>
          </div>
        </section>
      </main>

      <footer className="tp-footer">
        <div className="tp-container tp-footer-main">
          <div><a href="/" className="tp-brand"><span className="tp-brand-mark"><BrandMark /></span><span>tâm phúc<small>BẾP VIỆT · ẤM TÌNH THÂN</small></span></a><p>Bữa ngon, thêm gắn kết.</p></div>
          <nav aria-label="Liên kết cuối trang"><a href="#cau-chuyen">Câu chuyện</a><a href="#thuc-don">Thực đơn</a><a href="#cach-goi-mon">Cách gọi món</a><Link to="/login">Dành cho nhân viên <ArrowUpRight size={16} /></Link></nav>
          {(menu.restaurant?.address || menu.restaurant?.phone) && <div className="tp-contact">{menu.restaurant.address && <p><MapPin size={18} />{menu.restaurant.address}</p>}{menu.restaurant.phone && <a href={`tel:${menu.restaurant.phone.replace(/[^\d+]/g, '')}`}><Phone size={18} />{menu.restaurant.phone}</a>}</div>}
        </div>
        <div className="tp-container tp-footer-bottom"><span>© {new Date().getFullYear()} Tâm Phúc</span><span>Nấu bằng sự tận tâm. Gắn kết bằng bữa ngon.</span></div>
      </footer>
    </div>
  );
}
