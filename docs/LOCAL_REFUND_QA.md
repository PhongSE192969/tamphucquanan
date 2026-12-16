# Kiểm tra hoàn tiền và nội dung giao diện — 16/12/2026

Thực hiện trên PostgreSQL local `qr_restaurant`, cổng 5433, qua API/giao diện thật. Đã tạo bản sao lưu trước khi thay đổi dữ liệu trong `%LOCALAPPDATA%\TamPhuc\backups`. Không seed lại, không đổi schema, không xóa giao dịch.

## Hoàn tiền và kiểm tiền két

Hóa đơn `HDVVLY4AEA` đã thu 120.000đ trong một ca đã khóa. Mở ca riêng **Ca kiểm tra hoàn tiền**, tiền đầu ca **500.000đ**:

1. Hoàn 30.000đ tiền mặt qua API; hóa đơn chuyển sang hoàn một phần, tiền két theo sổ còn **470.000đ**.
2. Gửi lại cùng yêu cầu với cùng mã chống trùng: trả kết quả cũ, không tạo thêm khoản hoàn, không trừ két thêm lần nữa.
3. Trên giao diện quản lý, hóa đơn hiển thị đã hoàn 30.000đ. Bấm Hoàn tiền để hoàn nốt **90.000đ**; số tiền còn được hoàn điền đúng 90.000đ. Hóa đơn chuyển sang hoàn toàn bộ.
4. Màn kiểm tiền hiển thị đầu ca 500.000đ, đã hoàn 120.000đ, tiền két theo sổ **380.000đ**. Nhập số đếm được 380.000đ và chốt ca: chênh lệch **0đ**, ca đã khóa.

Đối chiếu trực tiếp bằng Prisma: đúng **hai** RefundAndAdjustment, lần lượt 30.000đ và 90.000đ; tổng bút toán CASH_DRAWER **-120.000đ** và REFUND_CONTRA **-120.000đ**. Ca hoàn tiền CLOSED_BALANCED, expectedClosingCashVnd và actualCountedCashVnd đều 380.000đ, cashDiscrepancyVnd = 0, có lockedAt. Ca thu tiền ban đầu vẫn giữ số dư 320.000đ và chênh lệch kiểm thử -5.000đ; không sửa số liệu ca đã khóa. PaymentTransaction của hóa đơn vẫn chỉ có một bản ghi thu ban đầu.

Kiểm tra từ chối trên API thật: hoàn 1.000,5đ, vượt số tiền đã thu và phương thức không hợp lệ đều trả 400, không ghi khoản hoàn. Test hồi quy còn kiểm tra gửi lại cùng mã với thông tin khác bị từ chối, không hoàn quá số tiền còn lại và không thay đổi dữ liệu khi đầu vào sai.

## Các lỗi đã sửa

- Số tiền hoàn không còn bị cắt phần thập phân rồi chấp nhận; phương thức chỉ nhận tiền mặt hoặc chuyển khoản.
- Thêm mã chống ghi trùng cho hoàn tiền. Giao diện giữ mã khi thử lại, chặn gửi lúc đang xử lý; máy chủ kiểm tra trong giao dịch có khóa.
- Có sự kiện hoàn tiền để các màn nhân viên cập nhật số liệu.
- Ô tiền kiểm đếm để trống khi chuyển sang ca khác, yêu cầu người dùng nhập tiền đã đếm; không điền sẵn số tiền theo sổ. Số tiền người dùng đang nhập được giữ khi dữ liệu làm mới.
- Không điền sẵn tên ca, tiền đầu ca, giá món hoặc khu vực bàn bằng giá trị mẫu. Khi chưa có ca mở, nút hoàn tiền bị khóa và có hướng dẫn đến phần mở ca.

## Rà ngôn ngữ và dữ liệu hiển thị

Đã đọc các nhãn và nội dung trang chủ, đăng nhập, khách gọi món/thanh toán, cùng toàn bộ màn vận hành dùng chung cho quản lý, thu ngân và bếp. Các nhãn kỹ thuật, viết hoa dài dòng và từ tiếng Anh không cần thiết được thay bằng cách gọi thông thường: **Các ca đã làm**, **Kiểm tiền cuối ca**, **Chốt ca**, **Thu tiền mặt**, **Hóa đơn đã thanh toán**, **Hoạt động gần đây**.

Tên ca, ngày làm việc, giờ mở/kết thúc được tách riêng; các khoản tiền hiển thị theo từng nhãn/dòng. Không hiển thị mã ca, phiên, đơn, mã nhân viên nội bộ, SKU và JSON thô. Nhật ký dùng tên hoạt động bằng tiếng Việt và các giá trị tiền/tình trạng có nhãn. Số bàn và nội dung chuyển khoản vẫn được giữ vì cần để phục vụ và thanh toán. Mã nội bộ vẫn còn trong database và API để truy vết, không sửa lịch sử.

Đã kiểm tra 7 trang quản lý tại 1366px và 390px: 14 tổ hợp không tràn ngang, không thấy các mẫu mã ca/đơn/hóa đơn dài, enum thu chi và nhãn E2E LOCAL trong phần nội dung mặc định. Kiểm tra thêm màn thu ngân, bếp, đăng nhập, trang chủ và lỗi QR không hợp lệ. Nội dung thành công của màn khách được rà từ mã nguồn; không mở thêm phiên bàn để tạo dữ liệu mới.

Kiểm tra thêm tìm ca theo ngày 16/12/2026: trả đúng hai ca của ngày đó; nút hoàn tiền bị khóa sau khi chốt ca. Bố cục ca trên desktop đặt form mở ca cạnh danh sách đã làm, các khoản tiền xuống dòng theo nhãn.

Build đạt và **17 test** đều đạt:

```powershell
npm run build
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js
```

Chưa kiểm thử chuyển tiền hoàn qua ngân hàng thật. Các khoản hoàn trên là dữ liệu kiểm thử được giữ lại trong database local để tra cứu.
