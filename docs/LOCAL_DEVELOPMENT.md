# Chạy ứng dụng với PostgreSQL local

## Bản đang chạy

- Trang chủ: <http://localhost:5173/>.
- Đăng nhập nhân viên: <http://localhost:5173/login>.
- API thật: <http://localhost:3000/api/v1/health>.
- PostgreSQL 17.8: `127.0.0.1:5433`, database `qr_restaurant`.
- Container: `tamphuc-postgres`; dữ liệu lưu trong volume `tamphuc-postgres-data`.

`DATABASE_URL` và `DIRECT_URL` trong `.env` được dùng để kết nối database này. PostgreSQL khác trên máy ở cổng 5432 hoạt động độc lập.

## Đăng nhập và nhập dữ liệu

- Tài khoản chủ quán: `chuquan`.
- Mật khẩu được tạo ngẫu nhiên, lưu tại `.env.local`, khóa `LOCAL_OWNER_PASSWORD`. File này đã được Git bỏ qua.
- Khởi tạo tối thiểu gồm cấu hình Tâm Phúc, các vai trò hệ thống, tài khoản chủ quán và danh mục trống **Thực đơn**.
- Không chạy development seed toàn bộ. Bộ thực đơn/bàn kiểm thử được mô tả bên dưới; không tạo tài khoản ngân hàng giả hoặc giao dịch đã thanh toán.

Sau khi đăng nhập, thêm món vào danh mục **Thực đơn**, tạo bàn và in mã QR của bàn đó để kiểm tra gọi món. Nhập tài khoản ngân hàng thụ hưởng thật trong phần cấu hình Chủ quán trước khi dùng VietQR. Dùng mật khẩu trong `.env.local` khi hệ thống yêu cầu xác nhận quyền Chủ quán.

Màn đăng nhập thông thường không điền sẵn tài khoản/mật khẩu mẫu hoặc đưa liên kết đến bàn mẫu. Các tiện ích đó chỉ bật trong lệnh `npm run ui:preview`, tách biệt với bản thật.

## Dữ liệu kiểm thử local đã bổ sung

Database local có các tài khoản `quanly`, `thungan`, `bep`; tổng cộng 5 danh mục, 8 món có ảnh và 6 bàn A01–A06. Tài khoản chủ quán giữ nguyên. Các món/giá này phục vụ thử nghiệm, ảnh minh họa được tạo bằng imagegen.

Mật khẩu từng vai trò nằm trong `.env.local` (Git bỏ qua). Bảng thông tin đăng nhập đầy đủ và liên kết khách chứa QR hợp lệ của từng bàn được lưu ngoài workspace web tại `%LOCALAPPDATA%\TamPhuc\LOCAL_TEST_ACCESS.md` trên Windows. Tệp `backups/LOCAL_TEST_ACCESS.md` chỉ ghi vị trí tệp hướng dẫn, không chứa mật khẩu hoặc mã QR.

Để chạy lại phần thiết lập khi API/web đã hoạt động:

```powershell
npm run local:setup-test-data
```

Script chỉ cho chạy với database local `qr_restaurant` ở cổng 5433, yêu cầu các biến `LOCAL_OWNER_*`, `LOCAL_MANAGER_*`, `LOCAL_CASHIER_*`, `LOCAL_KITCHEN_*` trong `.env.local`. Script gọi API thật với quyền chủ quán, chỉ tạo tài khoản/danh mục/SKU/mã bàn còn thiếu; không đổi mật khẩu, vai trò hoặc ghi đè dữ liệu đã tồn tại. Không tự tạo đơn, ca, hóa đơn, giao dịch thanh toán hay tài khoản ngân hàng giả.

Khi test đồng thời nhiều tài khoản, dùng các profile/trình duyệt riêng vì các tab cùng profile dùng chung thông tin đăng nhập.

## Khởi động lại

Mở Docker Desktop, sau đó chạy tại thư mục gốc dự án:

```powershell
docker start tamphuc-postgres
npm run dev:api
```

Mở terminal thứ hai:

```powershell
npm run dev:web
```

Database đã áp dụng migration `20261123000000_init_qr_smart_restaurant`. Không cần chạy lại seed khi khởi động. Dữ liệu còn nguyên trong volume khi dừng hoặc khởi động lại container.

## Kiểm tra

- Health báo `supabaseConnected: true` — đây là tên trường hiện có của API, kết nối đang dùng PostgreSQL local.
- Đã đăng nhập qua proxy Vite, kiểm tra danh tính, bàn, đơn, thực đơn, ca, dashboard, nhân sự, audit và cấu hình; các API phản hồi thành công. Dashboard trả 401 khi không có token.
- Form thêm món lấy ID danh mục từ database, không phụ thuộc ID mẫu `cat-01`.

Các test không mở kết nối database:

```powershell
node --test tests/unit-finance.test.js tests/socket-session-access.test.js
```

Không chạy toàn bộ `npm test` trên database đang sử dụng: integration suite hiện có bước dọn dữ liệu giao dịch. Cần một database kiểm thử riêng cho suite đó.

Kiểm tra đồng thời, mất kết nối khi thu/hoàn tiền và giao ca trên database local thật: xem [kết quả và cách chạy](LOCAL_RESILIENCE_QA.md). Lệnh `npm run local:test-resilience` tạo thêm giao dịch kiểm thử và giữ lại lịch sử; không chạy nếu đang có ca làm việc mở.

Kiểm tra ba tiến trình API cùng thu/hoàn tiền và chốt ca: `npm run local:test-multiprocess`. Xem [biên bản nhiều tiến trình](LOCAL_MULTIPROCESS_QA.md) về khóa PostgreSQL, rollback khi dừng API và phạm vi đã kiểm tra. Lệnh này cũng tạo thêm và giữ lại dữ liệu kiểm thử.

Kiểm tra khách/bếp/thu ngân/quản lý tự cập nhật giữa bốn API: `npm run local:test-realtime`. Xem [cấu hình và kết quả Socket.IO](LOCAL_REALTIME_QA.md). Kênh LISTEN dùng `REALTIME_DATABASE_URL` hoặc `DIRECT_URL`, cần cùng database và giữ phiên; mặc định mỗi API dùng tối đa 5 connection Prisma và một listener riêng.
