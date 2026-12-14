# Kiểm tra giao diện ngoài admin

Phạm vi: `/login`, `/m/table/:tableCode`; không chỉnh sửa màn hình `/admin`.

## Lệnh kiểm tra

```powershell
npm run build
node --test tests/unit-finance.test.js
npm run dev:web
```

API và PostgreSQL cần hoạt động để xác nhận luồng nghiệp vụ thật. Không chạy toàn bộ integration suite trên database có dữ liệu cần giữ: suite hiện tại có bước dọn dữ liệu giao dịch.

## Checklist responsive

Kiểm tra chiều rộng 320, 390, 768 và 1440px:

- Không tràn ngang toàn trang; thanh danh mục có thể cuộn riêng.
- Mobile: thẻ món nằm ngang, một cột; tablet: hai cột; desktop: ba cột.
- Thanh điều hướng bám trên cùng khi cuộn, không đè lên nội dung.
- Giỏ hàng nổi không che nút gửi bếp cuối trang; vẫn dùng được khi có safe area.
- Hóa đơn và phương thức thanh toán xếp dọc trên mobile, hai cột trên desktop.
- Số tiền và ký hiệu tiền tệ không bị tách dòng.
- Đăng nhập một cột trên mobile và hai cột từ tablet.

## Checklist tương tác

1. Tìm món theo tên, chọn danh mục; tìm tên không tồn tại và bấm xem tất cả.
2. Kiểm tra món hết hàng không có nút chọn; ảnh lỗi dùng ảnh dự phòng cục bộ.
3. Chọn món, tăng/giảm số lượng; kiểm tra tổng tiền giỏ hàng.
4. Bấm xem giỏ hàng: cuộn và đưa focus đến giỏ; chưa gửi đơn ở bước này.
5. Nhập ghi chú từng món và ghi chú chung, gửi đơn; kiểm tra đơn hiển thị ghi chú.
6. Hóa đơn 350.000đ, chọn đưa 500.000đ: tiền thừa dự kiến 150.000đ.
7. Nhập số tiền không làm trang tải lại hoặc tạo lại phiên bàn.
8. Tạo VietQR: nút chờ khi đang gửi yêu cầu; trạng thái chờ xác nhận vẫn phân biệt với thanh toán hoàn tất.
9. Tắt API: trang hiển thị lỗi và nút thử kết nối lại.
10. Dùng Tab/Shift+Tab/Enter để điều hướng; kiểm tra viền focus và nhãn ô nhập.
11. Đăng nhập: chọn tài khoản mẫu, kiểm tra hiện/ẩn mật khẩu và trạng thái đang xác thực.
12. Kiểm tra admin không bị ảnh hưởng bởi bộ CSS dành riêng cho giao diện khách/đăng nhập.

## Kết quả trong phiên chỉnh sửa

- Production build: đạt.
- Unit test tài chính: 8/8 đạt.
- Trình duyệt: đã kiểm tra login, thực đơn, tìm kiếm rỗng, giỏ hàng, ghi chú, gửi đơn minh họa và xem hóa đơn; đã kiểm tra hiển thị tại các kích thước kể trên.
- Database tại 127.0.0.1:5433 không kết nối được. Tương tác giao diện được kiểm tra thêm bằng API minh họa cục bộ, không kết nối database; chưa xác nhận end-to-end thanh toán/VietQR thật.
