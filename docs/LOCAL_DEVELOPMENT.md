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
- Không nạp development seed. Chưa có món ăn, bàn ăn, tài khoản ngân hàng hoặc giao dịch minh họa.

Sau khi đăng nhập, thêm món vào danh mục **Thực đơn**, tạo bàn và in mã QR của bàn đó để kiểm tra gọi món. Nhập tài khoản ngân hàng thụ hưởng thật trong phần cấu hình Chủ quán trước khi dùng VietQR. Dùng mật khẩu trong `.env.local` khi hệ thống yêu cầu xác nhận quyền Chủ quán.

Màn đăng nhập thông thường không điền sẵn tài khoản/mật khẩu mẫu hoặc đưa liên kết đến bàn mẫu. Các tiện ích đó chỉ bật trong lệnh `npm run ui:preview`, tách biệt với bản thật.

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
