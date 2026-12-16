# Đồng bộ trực tiếp giữa các API — 16/12/2026

Đã chạy **13 tình huống trên bốn tiến trình API độc lập**, dùng Socket.IO client thật và PostgreSQL local `qr_restaurant:5433`. Khách, bếp, thu ngân và quản lý kết nối vào bốn cổng riêng. Mỗi client tự đọc dữ liệu khi nhận sự kiện; bộ kiểm thử không gọi làm mới thủ công để vượt qua bước chờ cập nhật.

## Thay đổi

- Thêm kênh PostgreSQL `LISTEN/NOTIFY` dùng thư viện `pg`. Không thêm Redis, bảng, migration hoặc tác vụ xóa dữ liệu.
- Tín hiệu thay đổi được ghi bằng `pg_notify` trong **cùng transaction và connection** với giao dịch nghiệp vụ. PostgreSQL chỉ chuyển tín hiệu khi commit; rollback không phát thành công. Xem [quy tắc NOTIFY của PostgreSQL](https://www.postgresql.org/docs/17/sql-notify.html).
- Kênh chỉ mang mã sự kiện, loại thay đổi và danh sách phòng. Không đưa token, QR secret, nội dung hóa đơn hay số tiền lên kênh chung. API nhận tín hiệu gửi `sync:required` đến đúng phòng Socket.IO; client lấy dữ liệu qua API đã xác thực. Vì vậy sự kiện có nội dung lớn cũng không vượt giới hạn payload của NOTIFY.
- API nguồn bỏ qua tín hiệu của chính nó, giữ các thông báo trực tiếp hiện có. Gửi tới nhiều phòng dùng phép hợp để một socket thuộc hai phòng không nhận hai lần.
- Mỗi API giữ một connection LISTEN riêng, tự kết nối lại với khoảng chờ tăng từ 500ms đến 5 giây. Sau khi LISTEN sẵn sàng, các client đã xác thực tự đồng bộ lại để bù thay đổi bị bỏ lỡ. Đóng server cũng đóng connection và timer.
- Khách giữ một phòng hóa đơn chỉ đọc sau khi thanh toán. Kết nối đúng lúc bàn vừa đóng được chuyển vào phòng hóa đơn, không mở lại quyền gọi món. Hoàn tiền cập nhật cả phòng này.
- Màn khách giữ trạng thái phiên đã đóng, bỏ thông báo thanh toán cũ khi đã có dữ liệu mới, và hiển thị số tiền đã hoàn/còn lại sau hoàn. Màn nhân viên nhận thay đổi ca, thu/chi két và cập nhật từ API khác; gom tín hiệu liên tiếp để hạn chế gọi API dồn dập.
- Khi đối chiếu khoản nạp tiền lẻ, phát hiện thu/chi khác trước đây chỉ ghi phiếu và số dư ca, thiếu bút toán CASH_DRAWER. Đã bổ sung bút toán cùng transaction cho nạp tiền, chi phí và rút quỹ; tổng sổ tiền và biến động két của lượt cuối đều +71.000đ.
- Xác thực Socket.IO lấy vai trò và tình trạng tài khoản từ database. Lần xác thực cũ đang chờ không được ghi đè lần mới; xác thực lại thất bại thì rời các phòng nhân viên.
- Giới hạn mặc định pool Prisma còn 5 connection/API, cộng một connection LISTEN. Giữ nguyên `connection_limit` nếu đã đặt trong URL. Bốn API trước đây có thể vượt số connection PostgreSQL vì mỗi tiến trình mở pool mặc định lớn.

## Kết quả trên database thật

Lượt hoàn tất sau cùng: `%LOCALAPPDATA%\TamPhuc\qa\realtime-196a45f4.json`. Báo cáo chứa PID, ID bản ghi, số lần tự cập nhật và loại sự kiện; không chứa mật khẩu, token hoặc dữ liệu thanh toán chi tiết.

| # | Tình huống | Kết quả |
| --- | --- | --- |
| 1 | Bốn vai trò ở bốn API; khách dùng sai token | Vai trò hợp lệ kết nối được; sai token không vào phòng bàn/hóa đơn. |
| 2 | Khách gọi món tại API 1 | Bếp, thu ngân, quản lý ở API khác tự nhận dữ liệu mới. |
| 3 | Bếp nhận, chế biến, báo xong, phục vụ | Khách ở API khác nhận từng trạng thái, không kết nối lại hoặc bấm làm mới. |
| 4 | Khách khai báo tiền, thu ngân thu 100.000đ và thối 40.000đ | Hóa đơn 60.000đ đóng; khách thấy biên lai, ca quản lý/thu ngân tăng đúng 60.000đ. |
| 5 | Cắt riêng connection LISTEN của API khách, rồi hoàn 20.000đ khi socket khách vẫn nối | Listener tự nối lại, client tự lấy khoản hoàn bị bỏ lỡ. Socket khách không bị ngắt hoặc xác thực lại. |
| 6 | Khách có hóa đơn đã đóng ngắt/nối lại Socket.IO | Vào phòng hóa đơn chỉ đọc, giữ khoản hoàn; yêu cầu gọi món mới vẫn bị từ chối. |
| 7 | Client bắt đầu đăng ký bàn ngay sau khi đã thu tiền | Tự vào phòng hóa đơn, không vào lại phòng gọi món. |
| 8 | Dừng API bếp, khách gửi đơn lúc API đó tắt, khởi động lại cùng cổng | Socket tự nối, xác thực và tải được đơn đã bỏ lỡ. |
| 9 | Cập nhật mô tả món dài hơn 8KB | API khác nhận tín hiệu và đọc dữ liệu đầy đủ; khôi phục đúng mô tả ban đầu sau thử nghiệm. |
| 10 | Khóa dòng hóa đơn, cho API thu tiền ghi một phần SQL rồi dừng tiến trình | Không có tín hiệu thành công ở API quản lý; PostgreSQL rollback. Khởi động lại và thử cùng mã chỉ có một PaymentTransaction. |
| 11 | Ghi thu khác rồi chốt ca từ API khác | Thu ngân tự thấy tiền mới; quản lý tự thấy ca đã chốt. |
| 12 | Khách bàn khác và socket chưa xác thực theo dõi luồng | Không nhận tín hiệu hoàn tiền của bàn A; socket chưa xác thực không nhận thay đổi riêng. |
| 13 | Đọc trực tiếp hóa đơn, payment, refund, ledger, ca và bàn | Khớp tiền, hai bàn thử trở về trống, ca lịch sử giữ nguyên. |

| Khoản trong ca kiểm thử | Số tiền |
| --- | ---: |
| Tiền đầu ca | 500.000đ |
| Đã thu, hai hóa đơn | 90.000đ |
| Đã hoàn | 20.000đ |
| Nạp thêm tiền lẻ | 1.000đ |
| Két theo sổ và thực đếm cuối ca | **571.000đ** |
| Chênh lệch | **0đ** |

Đã kiểm tra trực quan bằng bốn trang web khác cổng: đơn tự xuất hiện ở bếp/khách, tiến độ phục vụ tự đổi, thu ngân tự thấy 60.000đ cần thu, khách tự chuyển sang biên lai, quản lý tự thấy két từ 500.000đ lên 560.000đ rồi còn 540.000đ sau hoàn. Khi rà màn khách, phát hiện thêm nhánh thiếu đăng ký hóa đơn sau thanh toán; đã sửa và kiểm tra bằng Socket.IO thật cùng test hồi quy. Chưa xem lại trực quan màn khách sau bản sửa cuối vì công cụ trình duyệt không còn truy cập được ở bước đó; không tính phần này là đã xác nhận bằng hình ảnh.

Các lần thử bị ngắt được giữ nguyên dữ liệu. Một lần bộ kiểm thử kỳ vọng HTTP 200 ở API thu/chi vốn trả 201; khoản thu đã ghi được kiểm tra, ca chốt khớp 571.000đ, sau đó sửa kỳ vọng và chạy lại trọn bộ. Các ca thử trước bản sửa sổ tiền có phiếu nạp 1.000đ nhưng thiếu bút toán tương ứng; giữ nguyên lịch sử ca đã khóa, không tự chèn lại bút toán vào ca cũ. Lượt cuối kiểm tra đầy đủ cả khoản nạp trong sổ tiền. Không hoàn tác/xóa giao dịch để che lỗi kiểm thử.

## Hồi quy

- **40/40 test** không kết nối database: kiểm tra commit/rollback, notification cùng transaction, bỏ qua echo/gói sai, reconnect/đóng listener, phân quyền phòng hóa đơn, xác thực nhân viên chạy đồng thời và bút toán thu/chi két.
- **14/14 kiểm tra thu/hoàn/chốt ca đồng thời** trên ba API và database local thật được chạy lại sau bản sửa Socket.IO, đều đạt. Không thu/hoàn trùng; két cuối của lượt đó 1.310.000đ, chênh lệch 0đ.
- Build web đạt.
- Thêm `pg` 8.23.1. Cập nhật các bản tương thích của Engine.IO, Engine.IO client, Socket.IO adapter và `ws` trong lockfile để xử lý cảnh báo bảo mật của đường truyền Socket.IO. Audit còn cảnh báo ở Prisma/config/deepmerge/effect và Zod cũ; chưa nâng major các thư viện đó trong phạm vi sửa realtime này.

```powershell
npm run local:test-realtime
npm run local:test-multiprocess
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js tests/resilience-regressions.test.js tests/api-client-network.test.js tests/repository-concurrency.test.js tests/socket-commit-boundary.test.js tests/postgres-relay.test.js tests/cash-movement-ledger.test.js
npm run build
```

## Cấu hình và chạy lại

`REALTIME_DATABASE_URL` là connection PostgreSQL trực tiếp hoặc session pool, cùng database với `DATABASE_URL`; để trống dùng `DIRECT_URL`, rồi mới đến `DATABASE_URL`. LISTEN cần connection giữ phiên, không dùng transaction pooler cho kênh này. API chỉ nhận HTTP sau khi listener ban đầu sẵn sàng; `/health` có `realtimeConnected` để kiểm tra tình trạng. Khi đổi database, cập nhật cấu hình và khởi động lại các API.

`DB_CONNECTION_LIMIT=5` là mặc định; URL có `connection_limit` được ưu tiên. Cần tính thêm một connection LISTEN cho mỗi API và chỗ cho backup/công cụ quản trị.

Lệnh kiểm thử từ chối database ngoài local `localhost`/`127.0.0.1:5433/qr_restaurant`, production, ca đang mở hoặc thiếu hai bàn trống. Cần tài khoản ba vai trò hiện có trong `.env.local`, thuế/phí bằng 0 và món đang bán giá 30.000đ. Lệnh tự mở/dừng đúng API do nó tạo, không dừng API chính hay PostgreSQL. Connection bị cắt trong phép thử cũng được chọn theo tên riêng của đúng PID API thử.

Để kiểm tra từng bước với trình duyệt, build web trước rồi chạy:

```powershell
node scripts/test-local-realtime.mjs --run --interactive
```

Script in các cổng và đường dẫn file `.advance`. Đặt số bước được in vào file đó để đi tiếp. Đây là file điều khiển kiểm thử riêng, không phải dữ liệu ứng dụng. `--resume <8-ky-tu>` chỉ tiếp tục ca thử đúng mã, còn mở và chưa có đơn; không hỗ trợ chạy lại giao dịch của ca đã hoàn tất.

Đã sao lưu trước thử nghiệm vào `%LOCALAPPDATA%\TamPhuc\backups\before-socket-relay-*.dump`. Không đổi schema/FK, không xóa dữ liệu. Mỗi lần chạy tạo thêm lịch sử kiểm thử; nếu lỗi, giữ báo cáo và bản ghi để kiểm tra. Không chạy toàn bộ `npm test` trên database đang làm việc vì integration suite cũ có bước xóa dữ liệu.

## Phạm vi

Tất cả API cần chạy bản mới và dùng chung database/kênh. Với HTTP long-polling sau một load balancer, vẫn cần sticky sessions cho kết nối Socket.IO; đã thử các cổng riêng, chưa dựng load balancer thật. Relay chuyển tín hiệu nghiệp vụ của SocketHub, không cung cấp các API quản trị socket toàn cụm. Khi mất mạng, giao diện đồng bộ trạng thái hiện tại sau khi nối lại, không phát lại từng toast lịch sử. Chưa thử chuyển tiền ngân hàng thật hoặc mất điện PostgreSQL.
