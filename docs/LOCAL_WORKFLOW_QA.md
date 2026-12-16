# Kiểm thử luồng vận hành trên PostgreSQL local — 16/12/2026

Kiểm thử bằng API thật và giao diện localhost, dùng tài khoản `quanly`, `thungan`, `bep`, cùng khách mở liên kết QR thật của bàn A06. Database `qr_restaurant` trong container `tamphuc-postgres`, cổng 5433. Đã sao lưu trước khi bắt đầu tại `%LOCALAPPDATA%\TamPhuc\backups`, ngoài thư mục web. Không chạy seed, migration hoặc suite integration có bước xóa dữ liệu.

## Kết quả đã lưu

| Lượt | Ca | Hóa đơn | Tiền khách đưa | Tiền thối | Thực thu | Đối soát |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | CA-20261215-PUGN17B1 | HDQ1IQ4946 | 500.000đ | 130.000đ | 370.000đ | Đầu ca 1.000.000đ; két 1.370.000đ; chênh lệch 0đ; CLOSED_BALANCED |
| 2 | CA-20261216-VOL6B119 | HDVVLY4AEA | 200.000đ | 80.000đ | 120.000đ | Đầu ca 200.000đ; lý thuyết 320.000đ; đếm 315.000đ; thiếu kiểm thử 5.000đ; quản lý duyệt, CLOSED_WITH_DISCREPANCY |

- Khách không đăng nhập, mở QR, chọn món và nhập ghi chú. Lượt 1 gồm lẩu, cơm chiên và trà đào; lượt 2 gồm hai đợt gọi với trà đào, chanh dây và gỏi cuốn.
- Nhân viên kích hoạt bàn; bếp nhìn thấy đơn/ghi chú và cập nhật chế biến → món xong; thu ngân đánh dấu phục vụ. Trạng thái cập nhật sang màn khách.
- Khách khai báo tiền mặt; hóa đơn khóa gọi thêm và vẫn chưa được đánh dấu thanh toán. Thu ngân xác nhận thực nhận/thối tiền, khách nhận biên lai hoàn tất ở lượt 1. Lượt 2 khôi phục hóa đơn đang chờ sau khi dịch vụ local bị dừng, rồi hoàn tất trên giao diện thu ngân.
- Quản lý đóng ca khớp quỹ ở lượt 1. Lượt 2 thu ngân nộp giải trình thiếu quỹ kiểm thử, sau đó quản lý nhập nhận xét và duyệt qua form mới; nút duyệt bị khóa khi chưa có nhận xét hợp lệ.
- Kiểm tra form thu ngân có dữ liệu tại 390px: không tràn ngang vùng nội dung. Bản ghi kiểm thử được giữ lại, không xóa lịch sử.

## Lỗi đã sửa và kiểm tra lại

1. **Ngày ca lệch sau nửa đêm Việt Nam:** trước đây cắt ngày từ timestamp UTC. Nay lấy ngày theo `Asia/Ho_Chi_Minh`, kiểm tra ranh giới nửa đêm, chuyển năm và năm nhuận. Ca lượt 2 mang ngày 16/12 đúng; ca lượt 1 được giữ nguyên lịch sử trước sửa, không sửa hồi tố.
2. **Đơn đã nhận nhưng món còn chờ xác nhận:** kích hoạt bàn nay cập nhật các món SUBMITTED của những đơn vừa được nhận; giữ nguyên món hủy và đơn khác. Đã kiểm tra trên hai đợt gọi thật ở lượt 2: trạng thái đơn và từng món đều “Bếp đã nhận”.
3. **Nhân viên mất realtime sau API restart:** đăng ký lại kênh nhân viên khi reconnect, tải lại dữ liệu; bổ sung sự kiện bàn, thực đơn và ca. Đã tái hiện lỗi trước sửa. Sau sửa, khởi động lại API, màn nhân viên tự cập nhật và nhận thêm đợt gọi thứ hai mà không reload trang.
4. **Duyệt ca phụ thuộc prompt:** thay hộp nhập trình duyệt không hoạt động trong môi trường nhúng bằng form nhận xét trên biên bản, kiểm tra tối thiểu 5 ký tự và khóa nút lúc gửi. Đã phê duyệt thành công ca lượt 2 bằng form này.

## Đối chiếu dữ liệu và kiểm tra chặn lỗi

Đọc trực tiếp PostgreSQL qua Prisma sau khi hoàn tất:

- Hai hóa đơn PAID, tổng paidAmountVnd = **490.000đ**, dư nợ đều 0; đúng hai xác nhận thu và hai PaymentTransaction, không thu trùng.
- Tổng bút toán CASH_DRAWER = **490.000đ** và SALES_REVENUE = **490.000đ**; tiền khách đưa 700.000đ, thối 210.000đ.
- Cả hai phiên bàn CLOSED, ba đơn SERVED; A06 trở về IDLE, activeSessionId rỗng. Cả hai ca có closedAt và lockedAt; ca lệch có approvedByUserId.
- Nhập tiền khách đưa thấp hơn hóa đơn bị chặn trên giao diện. Xác nhận thối 120.000đ cho hóa đơn 370.000đ/khách đưa 500.000đ bị từ chối; sửa thành 130.000đ thì thành công.
- Bếp gọi API duyệt ca bị 403; thêm biến động vào ca đã khóa bị 403 và số dư không đổi; đọc phiên khách đã đóng bằng token cũ bị 410.

Build đạt, `git diff --check` đạt. **16 test** tài chính, phân quyền Socket.IO và hồi quy ngày ca/trạng thái món đều đạt:

```powershell
npm run build
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js
```

VietQR được kiểm tra trường hợp chưa cấu hình ngân hàng: báo rõ thiếu cấu hình, không tạo giao dịch chuyển khoản hay đánh dấu đã trả. Chưa kiểm thử nhận tiền ngân hàng thật hoặc webhook. Sau lượt này đã [kiểm thử hoàn tiền mặt và kiểm tiền két](LOCAL_REFUND_QA.md). Khoản thiếu 5.000đ là tình huống kiểm thử được ghi rõ trong biên bản, không phải thất thoát thực tế.
