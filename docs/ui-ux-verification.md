# Kiểm tra giao diện ngoài admin

Phạm vi thiết kế: `/login`, `/m/table/:tableCode`. Màn `/admin` chỉ sửa giá trị chọn danh mục theo ID database thật, giữ nguyên bố cục và CSS. Xem [cách chạy database local](LOCAL_DEVELOPMENT.md).

## Lệnh kiểm tra

```powershell
npm run build
node --test tests/unit-finance.test.js tests/socket-session-access.test.js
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
- Test Socket.IO cô lập: 6/6 đạt (`node --test tests/socket-session-access.test.js`), không mở kết nối database. Kiểm tra token đúng/sai, payload thiếu/hỏng, phiên đóng/hủy, kích hoạt phiên và nhận xác nhận thanh toán cuối phiên.
- Trình duyệt: đã kiểm tra login, thực đơn, tìm kiếm rỗng, giỏ hàng, ghi chú, gửi đơn minh họa và xem hóa đơn; đã kiểm tra hiển thị tại các kích thước kể trên.
- Database tại 127.0.0.1:5433 không kết nối được. Tương tác giao diện được kiểm tra thêm bằng API minh họa cục bộ, không kết nối database; chưa xác nhận end-to-end thanh toán/VietQR thật.

## Xem thử không cần database

```powershell
npm run ui:preview
```

Mở `http://127.0.0.1:5174/login` hoặc đường dẫn được in trong terminal. API minh họa ở `127.0.0.1:3001`, tách khỏi API thật ở cổng 3000. Script không import Prisma hay kết nối database; mọi thay đổi chỉ nằm trong bộ nhớ và mất khi dừng script. Ctrl+C để dừng.

| Mã bàn minh họa | Tình huống |
| --- | --- |
| A01 | Thực đơn, giỏ hàng, gửi đơn và khai báo thanh toán minh họa |
| ORDERS | Sáu trạng thái đơn, ghi chú dài và món bị hủy |
| PENDING / REJECTED | Khai báo tiền mặt đang chờ / bị từ chối |
| PAID | Hóa đơn đã trả và biên lai tiền mặt |
| ZERO / VOIDED | Số dư 0; không hiển thị form mời trả tiền |
| EMPTY | Chưa có hóa đơn |
| SLOW / ERROR | Chờ 12 giây / lỗi kết nối minh họa |

Đường dẫn: `/m/table/<MÃ>?k=preview`. Ghi chú chung `UI_FAIL` mô phỏng gửi đơn lỗi sau vài giây. QR và tài khoản ngân hàng trong chế độ này là dữ liệu minh họa, không dùng để thanh toán. Đăng nhập chỉ trả thông báo thử nghiệm, không đăng nhập vào admin thật.

API phát sự kiện cập nhật thực đơn mỗi 30 giây. Có thể kiểm tra số sự kiện, số request và số kết nối tại `http://127.0.0.1:3001/__preview/stats`. Dùng endpoint **minh họa** dưới đây để kiểm tra giá/tình trạng món thay đổi khi giỏ đang mở:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/__preview/menu -ContentType application/json -Body '{"id":"item-01","priceVnd":95000}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/__preview/menu -ContentType application/json -Body '{"id":"item-01","availabilityStatus":"TEMP_UNAVAILABLE"}'
```

## Kiểm tra bổ sung sau lượt tinh chỉnh

- Thực đơn: đã rà 320, 360, 375, 390, 414, 480, 600, 639, 640, 767, 768, 820, 1000, 1001, 1024, 1280, 1440, 1920px; không tràn ngang hoặc che nút số lượng trong các trường hợp đã thử.
- Đăng nhập: đã rà 8 kích thước 320–1440px; ô tên đăng nhập đứng đầu thứ tự focus. Form nằm trước phần giới thiệu trên mobile.
- Đã sửa khoảng hở CSS tại breakpoint có kích thước lẻ; lưới món dùng 1/2/3 cột ở các mốc 640/1024px.
- Chi tiết món: mở ảnh/mô tả đầy đủ, thêm/tăng số lượng đồng bộ với giỏ, đóng bằng Escape trả focus đúng thẻ; món hết hàng không thêm được.
- Giỏ hàng: thay đổi giá cập nhật tạm tính và có thông báo; món vừa hết hàng khóa gửi đơn, vẫn bỏ riêng được; giới hạn 50 đúng với API hiện có.
- Tiền mặt: `350000.5` bị chặn, `500001` hợp lệ và tính tiền thừa đúng; giá trị nhập và ghi chú giữ nguyên qua các sự kiện realtime đã kiểm tra.
- Đã thử mạng chậm, retry, gửi đơn lỗi giữ giỏ và khóa chỉnh sửa trong lúc đang gửi.
- Tìm kiếm không dấu `tra dao` trả đúng món; nút xóa từ khóa và nút xem lại toàn bộ thực đơn trả focus về ô tìm kiếm, đã thử bằng Enter và trên mobile 390px.
- Lối tắt “Xem giỏ hàng” được đưa lên sau thanh điều hướng trong DOM, trước các thẻ món, giữ nguyên CSS fixed. Kiểm tra cấu trúc JSX và production build đạt; lượt kiểm tra Tab trực tiếp sau thay đổi này cần thực hiện lại vì công cụ trình duyệt bị ngắt kết nối.
- Chỉ hiển thị thông tin sao chép/chuyển khoản khi lần VietQR còn chờ thanh toán. Khi mã bị thay thế, từ chối hoặc đã xử lý, ẩn tài khoản/nội dung/số tiền cũ và hiển thị trạng thái kèm nút tải mã mới. Production build đạt; cần kiểm tra trực quan lại tình huống cập nhật mã khi công cụ trình duyệt hoạt động.
- Giữ hộp chi tiết món và giỏ có ghi chú nhiều dòng khoảng 20 phút: cập nhật realtime không đóng hộp, mất ghi chú hay phát sinh lỗi console trong lần thử.
- Chế độ minh họa chỉ kiểm tra UI/tương tác, không thay thế integration test với database và dịch vụ ngân hàng thật.

## Kiểm tra vòng đời phiên sau thanh toán

Luồng thật đóng phiên ngay khi thu đủ tiền. Màn khách cập nhật bằng API tải phiên có xác thực sau lần quét đầu tiên; không tự quét QR lại khi nhận sự kiện cập nhật. Khi máy chủ xác nhận thanh toán đủ, UI giữ mã hóa đơn/biên lai từ sự kiện đó, không suy ra các số tiền cuối cùng từ bản tạm tính cũ. Nếu chỉ nhận được phản hồi phiên đã đóng, UI hiển thị trạng thái đóng và ngừng gọi món/thanh toán, không tự chuyển sang lượt khách tiếp theo.

Trong chế độ xem thử, mở bàn A02 rồi dùng:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/__preview/complete -ContentType application/json -Body '{"tableCode":"A02","method":"CASH"}'
```

Thay `CASH` bằng `VIETQR` để kiểm tra xác nhận ngân hàng minh họa. Dùng bàn đang mở khác cho mỗi lần thử. Endpoint chỉ đóng dữ liệu minh họa trong bộ nhớ và phát sự kiện, không thu/chuyển tiền thật.

```powershell
# Mô phỏng phiên đóng khi tab không nhận được xác nhận thanh toán.
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/__preview/close -ContentType application/json -Body '{"tableCode":"A03"}'

# Ngắt transport cục bộ để client tự kết nối lại, giữ nguyên dữ liệu minh họa.
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/__preview/reconnect -ContentType application/json -Body '{}'
```

Đã kiểm tra: xác nhận tiền mặt/VietQR chuyển đúng màn hoàn tất; modal món đang mở được đóng; cập nhật thực đơn sau thanh toán không quét lại/tạo phiên mới; phản hồi 410 hiển thị phiên đã đóng mà không khẳng định đã thu tiền; kết nối lại đăng ký kênh phiên và giữ giá trị tiền đang nhập; thông báo xác nhận của bàn khác không thay đổi hóa đơn hiện tại.

## Số liệu theo dõi cục bộ ngày 15/12/2026

- Từ 08:21 đến 08:39 (giờ Việt Nam), 19 mẫu ghi nhận đúng 1 kết nối khách; số lần đăng ký phòng và quét QR không tăng. Trong cùng khoảng đó có 36 sự kiện thực đơn, 36 request thực đơn và 36 request tải phiên đã xác thực, không phát sinh quét/tạo phiên lại.
- Khi giữ biên lai đã hoàn tất từ 08:15 đến 08:19, sự kiện thực đơn vẫn tăng nhưng số request thực đơn, tải phiên và quét QR giữ nguyên.
- Sau khi công cụ trình duyệt ngắt kết nối, số kết nối khách về 0. Các mẫu sau đó chỉ phản ánh API minh họa còn chạy, không được tính là kiểm thử UI kéo dài.
- Kiểm tra cuối: production build đạt; 14/14 test tài chính và phân quyền Socket.IO đạt; cú pháp script xem thử và `git diff --check` đạt. Bố cục và CSS màn quản trị được giữ nguyên.
