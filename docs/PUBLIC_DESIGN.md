# Giao diện công khai Tâm Phúc

## Hướng thiết kế

Tham chiếu trực tiếp landing Greenova trong dự án `web_exe_nongnghiep_201/frontend/src/pages/landing/GreenovaLanding.jsx`: chữ sans đậm, xanh ngọc, nền sáng ấm, ảnh lớn, khối màu mềm và chuyển tiếp dạng sóng. Nội dung và hình ảnh chuyển sang bữa ăn Việt, dùng nhận diện Tâm Phúc.

- `/`: trang chủ mới với header desktop/mobile, hero, câu chuyện, thực đơn, hướng dẫn gọi món, FAQ và footer.
- `/login`: cùng header, font và màu; form đứng trước phần giới thiệu trên màn hình nhỏ. Giữ nguyên API xác thực và logic đăng nhập.
- `/m/table/:tableCode`: logo/header, ảnh chào mừng, font, màu hành động và các khối giỏ/thanh toán đồng bộ với trang chủ. Giữ nguyên luồng phiên, đơn và xác nhận thanh toán.
- `/admin`: được thiết kế trong lượt riêng với [không gian vận hành và menu bên trái](STAFF_WORKSPACE.md), đồng bộ logo/font/màu của trang công khai.

Styles mới ở `apps/web/src/public-experience.css`, dùng lớp riêng để không áp dụng theme vào admin. Font Be Vietnam Pro được phục vụ từ `/fonts`, kèm giấy phép SIL OFL. Ảnh `/images/vietnamese-table.jpg`, `/images/fresh-rolls.jpg` và `/images/menu/` được tạo bằng imagegen. Phần giới thiệu dùng ảnh thương hiệu; thực đơn vẫn đọc bản ghi và đường dẫn ảnh từ API.

## Dữ liệu và điều hướng

Trang chủ đọc `GET /api/v1/customer/menu`. Giá, món, danh mục và thông tin liên hệ lấy từ API; có trạng thái đang tải, lỗi với nút thử lại và thực đơn trống. Không tạo phiên bàn khi xem trang chủ. Không thêm món, bàn hoặc giao dịch mẫu vào database thật.

Nút gọi món trên trang giới thiệu dẫn đến thực đơn/hướng dẫn quét QR; khách chỉ đặt món trong phiên bàn hợp lệ. Không thêm nút đặt bàn, đăng ký hay lời chứng thực khi chưa có chức năng/dữ liệu tương ứng.

## Kết quả kiểm tra ngày 16/12/2026

- Production build đạt; 14/14 test tài chính và Socket.IO cô lập đạt.
- Trang chủ: kiểm tra 320, 360, 390, 414, 480, 639, 640, 767, 768, 820, 1000, 1001, 1024, 1280, 1440 và 1920px. Rà thêm 849/850px sau khi tinh chỉnh bố cục tablet. Không tràn ngang hoặc chồng logo/nút điều hướng trong các trường hợp đã thử.
- Đăng nhập: 10 độ rộng 320–1440px, không tràn ngang, input 16px, chuyển trang về đầu trang ngay; form đứng trước phần giới thiệu ở mobile/tablet nhỏ. Kiểm tra nút hiện/ẩn mật khẩu đổi đúng loại input và nhãn truy cập.
- Menu mobile: mở/đóng bằng nút và Escape, trả focus về nút mở. Các liên kết dẫn đúng section; FAQ dùng disclosure native.
- Kiểm tra tương phản trên 62 mẫu chữ trang chủ và 17 mẫu đăng nhập với nền màu: sau tinh chỉnh không còn mẫu dưới ngưỡng 4.5:1 cho chữ thường hoặc 3:1 cho chữ lớn. Đây không phải chứng nhận accessibility toàn bộ ứng dụng.
- QA màn khách dùng API fixture trong bộ nhớ, tách khỏi database thật: 15 độ rộng 320–1920px; lưới 1/2/3 cột, không tràn trang, header không chồng và nút số lượng không bị cắt. Nút tăng giữ kích thước 44px, chữ trắng trên nền teal.
- QA giỏ/modal: ghi chú nhiều dòng còn nguyên khi chuyển tab; modal mở, đóng bằng Escape và vừa màn hình mobile. VietQR thử tại 320/390/768/1440px, thông tin dài không tràn và mã hiển thị được.
- QA thực đơn công khai có dữ liệu: hiển thị 6 món đầu, mở thêm đủ 14 món, lọc đúng 3 đồ uống trong fixture.
- Bản thật: health kết nối PostgreSQL local, tài khoản chủ quán đăng nhập thành công. Đã kiểm tra trạng thái trống trước khi thêm bộ kiểm thử local gồm 8 món và 6 bàn; xem chi tiết trong hướng dẫn chạy local. Chưa thực hiện thanh toán ngân hàng thật.

Xem [khởi động bản thật](LOCAL_DEVELOPMENT.md) và [bộ kịch bản QA](ui-ux-verification.md).
