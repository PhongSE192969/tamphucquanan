# Kiểm tra nhiều tiến trình API — 16/12/2026

Đã chạy **ba tiến trình Node độc lập**, cùng kết nối PostgreSQL local `qr_restaurant`, cổng 5433. Mỗi API có cổng loopback và PID riêng. Dữ liệu, tài khoản và xử lý nghiệp vụ đều dùng hệ thống thật; không giả lập API/database, không seed lại, không đổi schema, không xóa lịch sử.

## Lỗi đã tái hiện và cách sửa

Trước khi sửa, mở một ca trên API thứ nhất rồi đọc `/shifts` trên hai API còn lại: không thấy ca vừa mở. Khóa JavaScript chỉ tuần tự hóa yêu cầu trong một tiến trình, còn các tiến trình dùng bản dữ liệu RAM riêng. Vì vậy, khóa cũ không bảo vệ được thao tác tính số dư và chống trùng giữa các API. Phép thử tái hiện chỉ mở/chốt ca không thu chi, không cố tình tạo sai tiền trong database.

Đã sửa ở repository, giữ nguyên nghiệp vụ và schema:

1. Mọi giao dịch ghi lấy cùng một `pg_advisory_xact_lock` trước khi đọc dữ liệu.
2. Đọc dữ liệu mới, kiểm tra nghiệp vụ, kiểm tra mã chống trùng và ghi toàn bộ thay đổi bằng **cùng một Prisma transaction và connection**. Dùng Read Committed để tiến trình vừa hết chờ khóa đọc được commit của tiến trình trước.
3. Mỗi request đọc có snapshot Repeatable Read riêng. AsyncLocalStorage tách dữ liệu của từng request và transaction, tránh đọc trạng thái đang ghi dở trong RAM.
4. Chỉ công bố trạng thái và phát sự kiện thành công sau khi commit. Nếu rollback, không phát thông báo đã thu/hoàn/chốt ca.
5. Nạp đầy đủ các mã chống trùng đã lưu, bỏ giới hạn 500 bản ghi khiến yêu cầu cũ có thể mất khả năng nhận diện khi database lớn dần.
6. Khách đăng ký kênh Socket.IO được kiểm tra bằng dữ liệu mới trong PostgreSQL.

Khóa transaction tự giải phóng khi transaction kết thúc hoặc connection bị ngắt. Cách dùng khóa và isolation dựa trên [tài liệu advisory locks của PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS) và [Read Committed](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED).

## 14 kiểm tra trên ba API

| # | Tình huống | Kết quả |
| --- | --- | --- |
| 1 | 9 yêu cầu mở ca trên ba API | Chỉ một ca mở; các yêu cầu còn lại bị từ chối. |
| 2 | Đọc ca vừa mở ở cả ba API | Cùng ca và cùng số tiền. |
| 3 | 9 lần quét QR và gửi cùng một yêu cầu gọi món | Một phiên bàn và một đơn. |
| 4 | 9 lần xác nhận thu tiền cùng mã | Một xác nhận, một PaymentTransaction và một lần cộng két. |
| 5 | 9 lần hoàn tiền cùng mã | Một khoản hoàn và một lần trừ két. |
| 6 | 9 khoản hoàn có mã riêng, tổng yêu cầu vượt tiền còn được hoàn | Chỉ năm khoản 20.000đ được chấp nhận; không vượt tiền đã thu. Hoàn nốt 10.000đ chuyển hóa đơn sang hoàn toàn bộ. |
| 7 | 9 lần thu cùng hóa đơn bằng các mã khác nhau | Một thành công, tám bị từ chối; không thu trùng. |
| 8 | Dừng cưỡng bức API khi đang ghi một phần transaction thu tiền | Toàn bộ thay đổi rollback, không thông báo thành công; khởi động lại và thử cùng yêu cầu chỉ ghi một lần. |
| 9 | Thu tiền, hoàn tiền và chốt ca đồng thời ở ba API | Không tự chốt theo số đếm cũ. Chốt trước thì giao dịch đến sau bị từ chối; tiền thay đổi trước thì yêu cầu chốt báo lệch và phải kiểm đếm lại. Script xác minh kết quả theo thứ tự xảy ra thực tế. |
| 10 | Giao ca rồi nhận tiền ở ca mới | Tiền ghi vào ca nhận tiền, ca đã khóa giữ nguyên. |
| 11 | Hoàn tiền trên API 1 rồi chốt bằng số đếm cũ trên cả ba API | Cả ba trả lỗi yêu cầu giải trình chênh lệch; chưa tạo bản chốt. Kiểm tra này bảo đảm đã chạy nhánh hoàn trước rồi mới chốt. |
| 12 | 9 lần chốt với số đếm đúng | Một lần chốt thành công, một bản đối chiếu; tám yêu cầu còn lại bị từ chối. |
| 13 | Giao dịch mới đến sau khi chốt; gửi lại giao dịch đã thành công | Giao dịch mới bị từ chối; yêu cầu cũ đúng mã trả kết quả đã lưu, không ghi thêm tiền. |
| 14 | Đọc trực tiếp hóa đơn, giao dịch thu, khoản hoàn, sổ tiền, thu chi và ca | Khớp số tiền; các ca lịch sử giữ nguyên; năm bàn thử đều trống. |

Để bảo đảm các API thực sự chờ nhau, bộ kiểm thử giữ khóa PostgreSQL trong thời gian ngắn, gửi yêu cầu vào cả ba API, kiểm tra `pg_locks` có ba tiến trình đang chờ rồi mới nhả khóa. Đây là điều phối thời điểm thực thi, không thay phản hồi hay dữ liệu nghiệp vụ.

Ở kiểm tra dừng API, một connection khác khóa dòng hóa đơn. API thu tiền đã ghi thay đổi ca/bàn/phiên trong transaction rồi bị chặn khi cập nhật hóa đơn; `pg_stat_activity` xác nhận đang chờ khóa. Connection đọc khác vẫn thấy số liệu đã commit trước đó và không nhận sự kiện thành công. Sau khi dừng tiến trình, kiểm tra lại ca, hóa đơn và bàn giữ nguyên, khóa được giải phóng; API khởi động lại thu đúng một lần.

## Tiền đã đối chiếu

| Khoản | Số tiền |
| --- | ---: |
| Tiền đầu ca thứ nhất | 1.000.000đ |
| Thu từ năm hóa đơn | 450.000đ |
| Hoàn tiền | 140.000đ |
| Biến động két theo ledger | +310.000đ |
| Ca thứ nhất: thu / hoàn / cuối ca | 420.000đ / 130.000đ / 1.290.000đ |
| Ca thứ hai: đầu ca / thu / hoàn | 1.290.000đ / 30.000đ / 10.000đ |
| Két cuối ca thứ hai | **1.310.000đ** |
| Chênh lệch từng ca | **0đ** |

Hai ca: **Ca kiểm tra nhiều máy chủ** và **Ca kiểm tra giao ca nhiều máy chủ**. Đã lưu báo cáo riêng tại `%LOCALAPPDATA%\TamPhuc\qa\multiprocess-47256bce.json`, gồm kết quả, PID và ID bản ghi để tra cứu; không chứa mật khẩu/token. Các API phụ được dừng sau khi thử, API localhost chính vẫn chạy.

Trong lần chạy này, thu và hoàn được xử lý trước yêu cầu chốt ca đầu: số đếm 1.240.000đ bị từ chối, kiểm đếm lại 1.290.000đ mới chốt thành công.

## Kiểm tra hồi quy và cập nhật màn quản lý

Bộ kiểm tra mất mạng được chạy lại trên repository mới. Một lượt bị HTTP 429 sau 21 kiểm tra vì màn quản lý tải chín API cho từng sự kiện dồn dập. Đã gom các sự kiện trong 300ms thành một lượt cập nhật, có hủy timer khi rời trang; không bỏ hoặc tăng giới hạn bảo vệ API. Hoàn tất các bước còn lại của lượt bị ngắt, chốt cả hai ca khớp tiền và giữ báo cáo lỗi ban đầu riêng. Sau đó chạy lại trọn bộ tự động: **28/28 đạt**, không còn HTTP 429.

Thêm năm test repository về thứ tự lấy khóa, dùng cùng connection, rollback khi nghiệp vụ/commit thất bại, không phát sự kiện trước commit, và snapshot đọc tách biệt với giao dịch đang chờ. Hai test Socket.IO kiểm tra thông báo thu tiền chờ commit và cảnh báo bảo mật vẫn gửi cho chủ quán khi chặn thao tác trái quyền. Tổng **31/31 test hồi quy đạt**, build web đạt.

```powershell
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js tests/resilience-regressions.test.js tests/api-client-network.test.js tests/repository-concurrency.test.js tests/socket-commit-boundary.test.js
npm run build
```

## Chạy lại và an toàn dữ liệu

Đã tạo bản sao lưu trước thử nghiệm trong `%LOCALAPPDATA%\TamPhuc\backups\before-multiprocess-*.dump`. Không có migration; dữ liệu cũ, khóa ngoại và lịch sử giao dịch được giữ nguyên. Các thay đổi tài chính chỉ được commit đồng thời trong một transaction, lỗi giữa chừng rollback toàn bộ.

```powershell
npm run local:test-multiprocess
```

Lệnh chỉ nhận database local `localhost`/`127.0.0.1:5433/qr_restaurant`, từ chối môi trường production, cần năm bàn trống, không có ca đang mở, thuế/phí bằng 0 và món đang bán giá 30.000đ. Tài khoản lấy từ `.env.local`. Lệnh tự mở ba API loopback bằng Node hiện có, kiểm tra rồi dừng đúng các tiến trình do nó tạo. Mỗi lần chạy **tạo thêm và giữ lại giao dịch kiểm thử**. Nếu lỗi, dữ liệu và báo cáo được giữ để kiểm tra, không tự xóa hoặc khôi phục đè.

Phép thử tái hiện lỗi đọc cũ, không thu chi:

```powershell
node scripts/test-local-multiprocess.mjs --run --probe
```

Không chạy toàn bộ `npm test` trên database này vì integration suite cũ có bước xóa dữ liệu. Nếu quay về mã cũ, chỉ chạy một API; không cần rollback schema hoặc sửa lại giao dịch đã commit.

## Giới hạn

- Tất cả API ghi vào cùng database phải dùng bản sửa này. Advisory lock là cơ chế phối hợp của ứng dụng; tiến trình cũ hoặc công cụ SQL ghi trực tiếp không tự tuân theo khóa.
- Khóa chung tuần tự hóa thao tác ghi, phù hợp với repository hiện tại vốn nạp toàn bộ trạng thái. Chưa đo tải lớn hoặc tối ưu thành khóa theo từng hóa đơn/ca.
- Các request đọc trả dữ liệu mới từ PostgreSQL. Socket.IO hiện phát sự kiện trong từng API, chưa có cơ chế chuyển sự kiện giữa các tiến trình. Client nối API khác cần làm mới hoặc kết nối lại để nhận dữ liệu mới; chưa xác nhận mô hình cân bằng tải không giữ phiên.
- Không chuyển tiền ngân hàng thật, không thử mất điện/hỏng ổ PostgreSQL. Dừng tiến trình API trong kiểm tra không làm dừng database hoặc API chính.
