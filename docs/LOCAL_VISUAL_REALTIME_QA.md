# Kiểm tra trực quan sau thanh toán và hoàn tiền — 16/12/2026

Đã mở đồng thời bốn tab Chrome thật trong một cửa sổ riêng, mỗi vai trò dùng một API khác cổng và cùng PostgreSQL local `qr_restaurant:5433`:

| Vai trò | Cổng |
| --- | ---: |
| Khách, bàn A02 | 57197 |
| Bếp | 57213 |
| Thu ngân | 57236 |
| Quản lý | 57257 |

Điều khiển qua cửa sổ Windows và đọc cả ảnh chụp màn hình lẫn cây accessibility. Không dùng phản hồi giả. Các giao dịch được thực hiện qua API thật theo từng bước để quan sát bốn trang đang mở. Không bấm **Làm mới**, F5 hoặc tải lại trang trong luồng gọi món → phục vụ → thanh toán → hoàn tiền.

## Lỗi tìm được trên Chrome

Sự kiện hoàn tiền đã đến, Node Socket.IO client đọc được số hoàn mới, nhưng Chrome vẫn hiển thị biên lai trước hoàn tiền. Mở Network của Chrome và gửi lại tín hiệu cho **khoản hoàn 20.000đ đã tồn tại**, không ghi thêm giao dịch tài chính: request đọc phiên bàn trả **HTTP 410, Served from disk cache**. Ô Disable cache trong DevTools vẫn tắt.

Endpoint dùng 410 để trả hóa đơn đã đóng cho khách có đúng token. Phản hồi 410 có thể được cache theo heuristic nếu không có chỉ dẫn cache phù hợp; xem [RFC 9110, 410 Gone](https://www.rfc-editor.org/rfc/rfc9110.html#name-410-gone). Vì vậy, tín hiệu realtime đúng vẫn có thể dẫn đến dữ liệu cũ trên trình duyệt, trong khi Node fetch không tái hiện cache đó.

Đã sửa tối thiểu:

- API đặt `Cache-Control: no-store` trước khi đọc database, áp dụng cả phản hồi thành công, hóa đơn 410 và lỗi xác thực/phân quyền.
- API client luôn dùng `fetch` với `cache: 'no-store'`, kể cả khi caller truyền lựa chọn cache khác. Điều này bỏ qua cả phản hồi 410 đã lưu từ bản cũ.
- Test hồi quy kiểm tra header của hóa đơn đã thu/hoàn, lỗi 401/403 và chế độ cache của request đọc hóa đơn. Bộ E2E kiểm tra header trên cả dữ liệu phiên đang mở và hóa đơn đã đóng.

## Kiểm tra lại bằng hình ảnh sau sửa

Build và nạp bản sửa một lần **trước khi bắt đầu lượt thử mới**; sau đó chỉ chuyển tab hoặc mở phần nội dung cần xem, không tải lại trang, không xóa cache, không bật Disable cache.

| Bước | Quan sát trực tiếp |
| --- | --- |
| Ban đầu | Khách chưa có đơn; ca mở với 500.000đ. Bốn tab đều đã đăng nhập/nhận đúng bàn và giữ kết nối. |
| Khách gọi hai Nước chanh dây | Bếp tự xuất hiện đơn bàn A02; khách tự thấy một đơn 60.000đ; thu ngân tự thấy hóa đơn cần thu 60.000đ. |
| Bếp cập nhật tiến độ | Màn khách tự chuyển sang **Đã phục vụ**. |
| Thu ngân nhận 100.000đ, thối 40.000đ | Màn khách tự chuyển sang **Thanh toán hoàn tất**, biên lai ghi đúng 100.000đ / 40.000đ / 60.000đ. Quản lý thấy két 560.000đ. |
| Hoàn 20.000đ, đồng thời ngắt riêng connection LISTEN của API khách | Kênh tự nối lại. Màn khách tự hiện **Đã hoàn tiền một phần**, **Đã hoàn cho khách: 20.000đ**, **Còn lại sau hoàn tiền: 40.000đ**, không còn khoản phải thanh toán. |
| Màn nhân viên sau hoàn | Quản lý và thu ngân cùng thấy tiền đã hoàn 20.000đ và két 540.000đ. Hóa đơn A02 tự rời danh sách chờ thu. |
| Kết thúc bộ thử | Thu thêm hóa đơn thứ hai 30.000đ, nạp tiền lẻ 1.000đ, chốt ca 571.000đ, chênh lệch 0đ. Màn thu ngân tự hiển thị ca đã chốt, khớp tiền. |
| API khởi động lại | Bốn tab nối lại vào đúng cổng. Màn khách vẫn giữ hóa đơn đã hoàn 20.000đ, không mở phiên gọi món mới. |

Đã quan sát trên màn hình desktop rộng 1707px. Bảng Network của Chrome cũng hiển thị bố cục khách ở chế độ thiết bị 440px trong lúc chẩn đoán; không coi đây là một vòng kiểm tra đầy đủ mọi breakpoint.

## Dữ liệu và xác minh

Lượt trước sửa: `%LOCALAPPDATA%\TamPhuc\qa\realtime-37ce8efc.json` — kiểm tra Node/API đạt nhưng **kiểm tra trực quan hoàn tiền không đạt** vì cache; giữ riêng kết quả này.

Lượt sau sửa: `%LOCALAPPDATA%\TamPhuc\qa\realtime-95a18167.json` — **13/13 kiểm tra trên bốn API đạt**, đối chiếu PostgreSQL: hai giao dịch thu tổng 90.000đ, hoàn 20.000đ, nạp 1.000đ, ledger biến động +71.000đ, két cuối 571.000đ và chênh lệch 0đ. Hai bàn thử trở về trống; các ca lịch sử giữ nguyên.

**42/42 test hồi quy đạt**, build web đạt:

```powershell
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js tests/resilience-regressions.test.js tests/api-client-network.test.js tests/repository-concurrency.test.js tests/socket-commit-boundary.test.js tests/postgres-relay.test.js tests/cash-movement-ledger.test.js
npm run build
```

Đã sao lưu trước lượt thử vào `%LOCALAPPDATA%\TamPhuc\backups\before-visual-realtime-*.dump`. Không seed lại, không migration, không xóa dữ liệu hoặc thay đổi ca đã khóa. Dữ liệu của cả lượt tái hiện lỗi và lượt kiểm tra lại được giữ để tra cứu.

Để xem lại, giữ bốn API ở các cổng trên; danh sách PID của các tiến trình xem trước nằm trong `%LOCALAPPDATA%\TamPhuc\qa\visual-preview-95a18167.json`. API chính `localhost:3000` và web `localhost:5173` vẫn chạy. Thông tin đăng nhập/token không được ghi vào biên bản hoặc commit.

## File liên quan

- [API router](../apps/api/src/modules/apiRouter.js): header không cache cho dữ liệu API.
- [API client](../apps/web/src/api/client.js): bỏ qua cache trình duyệt.
- [Test API client](../tests/api-client-network.test.js), [test hóa đơn](../tests/resilience-regressions.test.js): chống tái phát lỗi cache 410 và cache phản hồi riêng tư.
- [Bộ thử bốn API](../scripts/test-local-realtime.mjs): xác minh header ngay khi client tự nhận cập nhật.

Chưa thử chuyển tiền ngân hàng thật hoặc load balancer production. Bản sửa không thay công thức tính tiền hay quyền gọi món của phiên đã đóng.
