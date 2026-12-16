# Kiểm tra mobile và dependency bảo mật — 16/12/2026

## Thay đổi

- Sổ thu chi và hoạt động gần đây hiển thị thành thẻ có nhãn từng trường ở màn hình dưới 640px. Nội dung dài xuống dòng, số tiền thu/chi giữ dấu và màu, ngày và giờ tách dòng. Màn hình lớn giữ bảng và phân trang.
- Giữ cấu trúc table/row/cell cho công cụ hỗ trợ đọc màn hình. Tiêu đề cột được ẩn trực quan trong chính bảng; đã sửa vị trí của tiêu đề ẩn để không tạo thêm thanh cuộn toàn trang.
- Bỏ dependency Zod không có import hoặc schema sử dụng trong repository; các kiểm tra nghiệp vụ và boundary hiện có vẫn được giữ. Không nâng Zod major chỉ để giữ một dependency thừa.
- Giữ Prisma/client 6.19.3. Override riêng dependency con của `@prisma/config`: `deepmerge-ts` 8.0.2 và `effect` 3.22.1. Không thay schema, không migration.

## Cảnh báo đã xử lý

Trước sửa, `npm audit` có 5 cảnh báo high: Zod và chuỗi Prisma/config/deepmerge-ts/Effect. Sau sửa, cả `npm audit` và `npm audit --omit=dev` báo **0 vulnerabilities**.

Nguồn xác định bản vá: [deepmerge-ts advisory](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw), [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Đã đọc [breaking changes deepmerge-ts 8](https://github.com/RebeccaStevens/deepmerge-ts/releases/tag/v8.0.0): config loader hiện dùng `deepmerge` cho cấu hình, không dùng `deepmergeInto` hoặc kiểu Map cho các trường cấu hình được kiểm tra. Có thêm test chạy loader thật với cấu hình lồng nhau và kiểm tra từ chối cấu hình sai kiểu.

Override là giải pháp tương thích được kiểm tra trên Prisma 6.19.3; khi nâng Prisma/config phải rà lại override, chạy loader test, validate/generate và test DB bên dưới. Không dùng `npm audit fix --force` hoặc tắt kiểm tra bảo mật.

## Giao diện đã xem trực quan

Dùng trình duyệt tại localhost, đăng nhập tài khoản hiện có và đọc dữ liệu PostgreSQL local thật:

| Phạm vi | Kết quả |
| --- | --- |
| 7 mục quản lý tại 320, 390, 768px | Không tràn ngang toàn trang; form và menu trái hoạt động. Trên tablet, bảng nằm trong vùng cuộn riêng nếu cần. |
| Sổ thu chi và nhật ký trên mobile | Đọc đủ số tiền, diễn giải, ngày/giờ và chi tiết chốt ca trên thẻ. Sau sửa cuối, viewport 320×740, document 320×740; main không tràn ngang, chỉ còn vùng main cuộn dọc. |
| Phân trang thu chi | Nút tiếp chuyển từ dòng 1–6 sang 7–12, STT 7–12 khớp dữ liệu. |
| Khách 390px | Chọn món vào giỏ, mở giỏ, xem ghi chú và xóa giỏ chưa gửi; thanh giỏ và nội dung nằm trong khung. |
| Bếp 320px | Đơn A02 mới tự hiện, đọc đủ 2 phần nước, ghi chú và nút nhận/chế biến. Menu chỉ có mục được phép của bếp. |
| Thu ngân 320px | Hóa đơn A02 60.000đ và nút thu tiền hiển thị đủ. |
| Khách sau thanh toán/hoàn tiền | Không refresh: thu 100.000đ, thối 40.000đ, hóa đơn 60.000đ; sau hoàn hiển thị đã hoàn 20.000đ, còn lại 40.000đ, phải trả 0đ. Console khách không có error/warn trong lượt xem. |

Đây là kiểm tra bằng viewport trình duyệt, chưa phải chạy trên thiết bị iOS/Android vật lý hoặc kiểm thử bằng trình đọc màn hình.

## Kiểm tra tự động và database

- `npm run build`: đạt.
- `npx prisma validate --schema=apps/api/prisma/schema.prisma`: đạt.
- `npm run db:generate`: tạo client 6.19.3 thành công.
- 44 test đạt, gồm tài chính, hoàn tiền, idempotency, mất mạng, khóa transaction, phân quyền socket, cache biên nhận và loader Prisma. Chạy các file cụ thể; không chạy suite integration có bước xóa dữ liệu.
- Hai lượt `local:test-realtime`, mỗi lượt 13 kiểm tra đạt trên PostgreSQL local: `62209a56` và `cec41b27`. Lượt thứ hai dừng theo từng giai đoạn để kiểm tra trực quan; không refresh các màn khách/bếp đang quan sát giao dịch.
- Mỗi lượt thu 90.000đ, hoàn 20.000đ, bổ sung tiền lẻ 1.000đ; đầu ca 500.000đ, cuối ca **571.000đ**, chênh lệch **0đ**. Có kiểm tra mất LISTEN, API restart, rollback giữa transaction, retry và không lộ dữ liệu sang khách khác.
- Báo cáo riêng không chứa token: `%LOCALAPPDATA%\TamPhuc\qa\realtime-<runId>.json`.

Đã sao lưu trước các lượt ghi dữ liệu: `%LOCALAPPDATA%\TamPhuc\backups\before-mobile-security-20261216-113930.dump`. Giữ nguyên dữ liệu cũ và lịch sử kiểm thử, không seed lại hoặc xóa giao dịch. Rollback code bằng revert các commit tương ứng rồi cài dependency theo lockfile; không cần rollback schema.

## Chạy lại

```powershell
npm audit
npm audit --omit=dev
npm run db:generate
npx prisma validate --schema=apps/api/prisma/schema.prisma
node --test tests/unit-finance.test.js tests/socket-session-access.test.js tests/workflow-regressions.test.js tests/refund-regressions.test.js tests/resilience-regressions.test.js tests/api-client-network.test.js tests/repository-concurrency.test.js tests/socket-commit-boundary.test.js tests/postgres-relay.test.js tests/cash-movement-ledger.test.js tests/prisma-config-compatibility.test.js
npm run build
npm run local:test-realtime
```

Lệnh cuối tạo và giữ lại giao dịch mới; chỉ chạy khi không có ca đang mở và đủ bàn trống trên database local. Không dùng `npm test` trên database đang làm việc vì suite integration cũ có bước dọn dữ liệu.
