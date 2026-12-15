# Không gian vận hành Tâm Phúc

Màn `/admin` dùng chung bố cục cho quản lý, thu ngân, bếp và chủ nhà hàng. Điều hướng được lọc theo quyền hiện có. Logo dùng lại `BrandMark` của trang công khai; font Be Vietnam Pro, màu xanh ngọc và nền sáng được đồng bộ với landing page.

## Bố cục và thao tác

- Từ 1024px: menu ở **bên phải**, mở rộng 252px hoặc thu thành thanh biểu tượng 76px. Nút Menu và nút thu gọn đều điều khiển cùng thanh menu, có chuyển động khi đổi kích thước.
- Dưới 1024px: Menu mở hộp thoại trượt từ phải. Có nút đóng, đóng bằng Escape hoặc bấm nền ngoài; giữ focus trong hộp thoại và trả focus về nút mở sau khi đóng. Menu hiển thị tên và vai trò đang đăng nhập.
- Header và menu nằm trong khung `100dvh`; nội dung cuộn riêng. Bảng rộng cuộn trong vùng bảng, không kéo tràn cả trang. Các cột và form thu về một cột khi thiếu chiều rộng.
- Tổng quan xếp sổ cái dưới hai thẻ ngắn, bên cạnh thống kê nhân sự. Các thẻ không bị kéo cao theo thẻ dài nhất. Nhân sự và kết nối cũng được xếp lại để giảm vùng trống.
- Thu ngân chỉ hiện cột xác nhận khi cần; thực đơn của thu ngân/bếp dùng hết chiều rộng, không giữ chỗ cho form thêm món của quản lý.
- Có trạng thái tải, lỗi kèm thử lại và dữ liệu trống. Khi làm mới thất bại, thông báo rõ dữ liệu đang hiển thị thuộc lần cập nhật thành công trước đó.

## Danh sách và dữ liệu

Tìm kiếm hỗ trợ tiếng Việt có/không dấu. Bàn, bếp và thực đơn có bộ lọc trạng thái. Có phân trang và chọn số dòng cho bàn, đơn bếp, món, hóa đơn chờ thu/đã thanh toán, lịch sử ca, nhân sự, audit, cảnh báo, doanh thu theo món/nhân sự và sổ cái. Đổi tìm kiếm hoặc bộ lọc sẽ về trang đầu; trang hiện tại được giới hạn khi số dòng giảm.

Phân trang thực hiện trên dữ liệu trả về từ API hiện có. **Tổng tiền và chỉ số tài chính vẫn tính từ toàn bộ dữ liệu**, không từ trang đang xem. Đây chưa phải phân trang ở server; các giới hạn lịch sử của API hiện có vẫn áp dụng.

Mã QR lấy từ bản ghi bàn thật, bao gồm liên kết Trang khách trên header. Hộp mã QR dùng dialog native. Form ngân hàng chỉ có ở chủ nhà hàng; quản lý thấy thông tin hiện hành. Mã tham chiếu chuyển khoản để trống để người xác minh nhập mã thật thay vì tự điền một mã giả.

Không thay schema, seed lại database hoặc tạo thêm ca, đơn, hóa đơn, thanh toán và tài khoản ngân hàng trong lượt sửa này. Đăng nhập kiểm tra có thể tạo bản ghi audit bình thường của hệ thống.

## Kiểm tra ngày 16/12/2026

Kiểm tra trên localhost kết nối PostgreSQL local và đăng nhập bằng tài khoản thật của ba vai trò:

| Vai trò | Trang đã kiểm tra | Độ rộng | Số tổ hợp |
| --- | --- | --- | --- |
| Quản lý | Tổng quan, bàn, thu ngân, bếp, thực đơn, ca, nhân sự/hệ thống | 320, 390, 768, 1024, 1280, 1920px | 42 |
| Thu ngân | Bàn, thu ngân, bếp, thực đơn, ca | 320, 768, 1440px | 15 |
| Bếp | Bàn, bếp, thực đơn | 320, 768, 1440px | 9 |

66 tổ hợp không tràn ngang document, header hoặc vùng nội dung chính. Đã kiểm tra trực quan desktop/mobile, menu thu gọn, menu điện thoại, Escape và focus; mở/đóng mã QR tại 390px; chuyển trang thống kê nhân sự và thực đơn; tìm `rau muong`; lọc trạng thái không có kết quả; xóa lọc về trang đầu. Không thấy lỗi/warning trong console ở phiên kiểm tra.

Rà thêm Tổng quan ở 1000, 1152, 1280 và 1366px, cao 768px sau khi chỉnh ngưỡng xếp cột. Thống kê nhân sự chiếm cột riêng, sổ cái tận dụng vùng dưới các thẻ ngắn; không tràn ngang. Nút đóng hộp QR trả focus đúng về nút QR của bàn, menu bếp hiển thị thông tin nhân viên và ngữ cảnh bếp.

Kiểm tra mã nguồn:

```powershell
npm run build
node --test tests/unit-finance.test.js tests/socket-session-access.test.js
git diff --check
```

Build và 14 test đạt. Không chạy integration suite có bước dọn dữ liệu trên database đang sử dụng.

Database lúc kiểm tra chưa có đơn và hóa đơn. Đã kiểm tra trạng thái trống của bếp/thanh toán; chưa xác minh toàn bộ giao diện của đơn nhiều món, ca đang mở hoặc quy trình thu/hoàn tiền qua trình duyệt với giao dịch phát sinh. Các phép tính và payload tài chính giữ nguyên. Cần một phiên thử nghiệp vụ có giao dịch được phép trước khi kết luận toàn bộ quy trình thanh toán đạt.

Các file chính: `apps/web/src/components/StaffWorkspace.jsx`, `apps/web/src/components/Pagination.jsx`, `apps/web/src/staff-dashboard.css`, `apps/web/src/pages/ManagementDashboardPage.jsx`.

Xem [hướng dẫn chạy bản thật](LOCAL_DEVELOPMENT.md).
