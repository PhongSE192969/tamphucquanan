# Kiểm tra đồng thời và mất kết nối — 16/12/2026

Đã chạy **28 kiểm tra** qua API thật trên PostgreSQL local `qr_restaurant`, cổng 5433. Dùng tài khoản quản lý, chủ quán, thu ngân và bếp hiện có. Không đổi schema, không seed lại, không xóa lịch sử. Đã sao lưu trước khi chạy vào `%LOCALAPPDATA%\TamPhuc\backups`.

## Cách gây mất kết nối

Một HTTP proxy chỉ lắng nghe trên loopback chuyển yêu cầu đến API đang chạy ở `127.0.0.1:3000`. Có hai điểm ngắt:

- **Trước khi gửi đến API:** ngắt socket, xác minh PostgreSQL chưa có giao dịch, gửi lại và kiểm tra chỉ ghi một lần.
- **Sau khi API ghi xong:** nhận hết phản hồi từ API rồi ngắt socket phía khách. Gửi lại cùng mã chống trùng phải trả kết quả cũ, không thu/hoàn/gọi món thêm lần nữa.

Áp dụng cả hai điểm ngắt cho gọi món, thu tiền và hoàn tiền. API, xử lý nghiệp vụ và PostgreSQL không được giả lập. Socket.IO cũng bị ngắt rồi kết nối lại, xác thực lại và nhận được sự kiện chốt ca.

## Những tình huống đã đạt

| Nhóm | Kiểm tra và kết quả |
| --- | --- |
| Quét QR | 8 yêu cầu đồng thời chỉ tạo một phiên bàn. |
| Gọi món | 8 yêu cầu cùng mã chỉ tạo một đơn; sai mã truy cập bị từ chối; đổi nội dung nhưng dùng lại mã cũ bị từ chối. Ngắt trước/sau ghi dữ liệu không nhân đôi đơn khi thử lại. |
| Bếp và thực đơn | Bếp nhận đơn, chế biến, báo xong và giao món. Món vừa tạm hết bị từ chối khi khách gửi đơn; khôi phục đúng trạng thái ban đầu sau thử nghiệm. |
| Khai báo tiền khách đưa | 8 yêu cầu cùng mã chỉ có một bản khai. Sai mã truy cập hoặc đổi số tiền của yêu cầu cũ bị từ chối. |
| Thay đổi trước khi thu | Khóa gọi thêm khi đang thanh toán; hủy món và giảm giá làm bản khai cũ không còn dùng để xác nhận thu tiền. Thu ngân không có quyền giảm giá. Số tiền lẻ dưới một đồng bị từ chối. |
| Thu tiền | Quản lý và thu ngân gửi 8 yêu cầu cùng mã: một giao dịch. 8 mã khác nhau cho cùng hóa đơn: một thành công, bảy bị từ chối. Dùng lại mã của hóa đơn khác hoặc đổi tiền nhận/tiền thối bị từ chối. |
| Hoàn tiền | Quản lý và chủ quán gửi 8 yêu cầu cùng mã: một khoản hoàn. 8 khoản hoàn có mã riêng chỉ thành công trong số tiền còn được hoàn, không vượt số đã thu. |
| Hóa đơn đã thu/hoàn | Không được sửa tiền bằng giảm giá, hủy đơn, hủy món hoặc mở lại hóa đơn để gọi thêm. Phải dùng luồng hoàn tiền. |
| Phân quyền | Bếp không được xác nhận thu; thu ngân và bếp không được hoàn; không đăng nhập bị từ chối ở API. |
| Chốt ca | Bản khai tiền chưa xác nhận chặn chốt ca. Thu ngân chốt đồng thời với quản lý hoàn tiền: khóa ca trước thì khoản hoàn bị từ chối; hoàn trước thì số đếm cũ bị báo lệch, phải kiểm đếm lại. Không tự duyệt số đếm cũ. |
| Giao ca | Bàn chưa thanh toán được giữ qua ca sau. Tiền thu ghi vào ca nhận tiền; khoản hoàn sau khi khóa ca ghi vào ca mới. Ca đã khóa và các ca lịch sử không bị sửa. |
| Khách bị mất mạng | Khách có đúng mã truy cập lấy lại được hóa đơn đã thanh toán sau khi bỏ lỡ sự kiện thời gian thực. Không mở lại phiên cũ; sai mã truy cập không nhận được hóa đơn. |
| Ngân hàng chưa cấu hình | Tạo VietQR và webhook chưa bật bị từ chối; không sinh giao dịch thu hoặc lượt chuyển khoản. Không tạo ngân hàng giả. |
| Đối chiếu cuối | Đọc trực tiếp PaymentTransaction, RefundAndAdjustment, FinancialLedgerEntry, Shift và RestaurantTable bằng Prisma. Năm bàn thử đều trở về trống. |

Script kiểm tra kết quả theo thứ tự xử lý thực tế khi chốt ca chạy đua với hoàn tiền. Lần chạy này chốt ca đầu trước: khoản hoàn 30.000đ bị từ chối, sau đó được thực hiện trong ca mới. Nhánh hoàn trước rồi yêu cầu kiểm đếm lại chưa xảy ra trong lần chạy này.

## Số tiền đã đối chiếu

| Khoản | Số tiền |
| --- | ---: |
| Tiền đầu ca thử thứ nhất | 1.000.000đ |
| Đã thu, 5 hóa đơn | 465.000đ |
| Đã hoàn | 190.000đ |
| Tổng biến động tiền két | +275.000đ |
| Két cuối ca thứ nhất | 1.260.000đ |
| Ca thứ hai: nhận đầu ca | 1.260.000đ |
| Ca thứ hai: thu / hoàn | 45.000đ / 30.000đ |
| Két cuối ca thứ hai | **1.275.000đ** |
| Chênh lệch cả hai ca | **0đ** |

Hai ca hiển thị trên giao diện: **Ca kiểm tra kết nối** và **Ca kiểm tra giao ca**, đều đã chốt, khớp tiền. Các giao dịch thử được giữ lại để tra cứu. Báo cáo riêng của lần chạy nằm tại `%LOCALAPPDATA%\TamPhuc\qa\resilience-9ab66a0c.json`, chứa ID bản ghi và kết quả kiểm tra, không chứa mật khẩu hoặc token.

## Lỗi đã sửa

- Kiểm tra quyền truy cập của khách trước khi trả kết quả đã lưu; gắn bản khai tiền với đúng phiên bàn. Trước đây biết mã yêu cầu cũ có thể lấy lại phản hồi mà chưa xác thực mã phiên.
- Đưa kiểm tra chống trùng vào cùng khóa giao dịch; kiểm tra yêu cầu gửi lại có đúng hóa đơn, món và số tiền ban đầu. Giao diện thu tiền giữ nguyên mã khi thử lại.
- Từ chối xác nhận bằng bản khai đã hủy hoặc có số tiền hóa đơn cũ sau khi hủy món/giảm giá.
- Từ chối số tiền không nguyên thay vì âm thầm cắt phần lẻ; trả lỗi đầu vào rõ ràng cho giảm giá.
- Chặn sửa hóa đơn đã thu hoặc đã hoàn bằng các thao tác hủy, giảm giá, mở khóa.
- Gửi lại thao tác nhận bàn không còn chuyển phiên đang thanh toán về trạng thái gọi món.
- Cho khách đã xác thực xem lại hóa đơn khi kết nối lại sau khi phiên đóng; không tạo phiên mới.
- Giới hạn thời gian chờ API và báo rõ trường hợp mất phản hồi: giao dịch có thể đã ghi nhận, cần kiểm tra hóa đơn trước khi thử lại.

## Chạy lại

Khởi động API, web và PostgreSQL local như [hướng dẫn local](LOCAL_DEVELOPMENT.md). Cần `.env.local` chứa tài khoản hiện có của bốn vai trò, ít nhất năm bàn trống, không có ca đang mở, thuế/phí bằng 0 và các món đang bán giá 30.000đ, 35.000đ, 45.000đ, 55.000đ. Script từ chối database ngoài local và từ chối tài khoản ngân hàng đang cấu hình.

```powershell
npm run local:test-resilience
```

Lệnh này **tạo thêm và giữ lại giao dịch trên database local**. Khi lỗi, script giữ dữ liệu và ghi báo cáo trong `%LOCALAPPDATA%\TamPhuc\qa`; không tự dọn dữ liệu. Chỉ hỗ trợ tiếp tục lần bị ngắt ở giai đoạn đầu, khi ca đầu vẫn mở và đúng mã của lần đó:

```powershell
node scripts/test-local-resilience.mjs --run --resume <ma-lan-chay-8-ky-tu>
```

Không tiếp tục hoặc ghi đè báo cáo của lần đã hoàn tất. Với lỗi ở giai đoạn muộn, kiểm tra báo cáo và tình trạng ca trước khi thao tác tiếp.

Kiểm tra hồi quy không kết nối database: **24/24 đạt**; build web đạt.

```powershell
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js tests/resilience-regressions.test.js tests/api-client-network.test.js
npm run build
```

Không dùng toàn bộ `npm test` trên database đang làm việc: integration suite cũ có bước xóa dữ liệu.

## Phạm vi còn lại

Chưa kiểm tra chuyển tiền ngân hàng thành công, webhook từ ngân hàng thật, giao dịch thiếu/thừa tiền qua ngân hàng vì local chưa cấu hình tài khoản và webhook. Không có tiền thật được chuyển. Các kiểm tra đồng thời trong biên bản này áp dụng cho **một tiến trình API local**. Đã có lượt [kiểm tra ba tiến trình riêng](LOCAL_MULTIPROCESS_QA.md) và bản sửa khóa PostgreSQL sau đó. Proxy kiểm tra lỗi đường truyền trước/sau commit, không kiểm tra mất điện PostgreSQL hay khôi phục sau hỏng ổ đĩa.
