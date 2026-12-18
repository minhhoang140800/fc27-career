# Career Deck 3.5.0

Career song song được ưu tiên; kết nối FC 27 tiếp tục dùng dữ liệu PC. Ghi về save FC 27 vẫn tắt ở cả hai phía.

## Đã thay đổi

- Career riêng giữ tiến trình khi có save PC mới. Tạo nhánh mới, nhập bản sao hoặc khôi phục nhánh đều lưu lại Career hiện tại.
- Xuất/nhập bản sao JSON trong Thêm. Giữ định danh save gốc và journal để phục vụ nghiên cứu ghi về PC sau này.
- Lưu trận đang chơi; tải lại trang có nút Tiếp tục trận. Chuyển ứng dụng tạm dừng trận và lưu checkpoint.
- Mô phỏng không gian cho trận xem trực tiếp: người giữ bóng, rê bóng tiến lên, đường chuyền có thời gian bay, đánh giá đường chuyền, chạy hỗ trợ, áp sát và cắt bóng. Vị trí sút tạo ra xG/bàn thắng.
- Trung tâm thêm việc cần xử lý và lịch sắp tới; gom sim nhanh vào Tua thời gian; còn năm mục điều hướng.
- Tách trạng thái lưu trên thiết bị khỏi kết nối PC. Rút gọn chú thích, giữ hướng dẫn thao tác ngắn.
- Thêm màu nhấn, ngân sách Career tùy chỉnh, lưu/khôi phục preset đội hình, hoàn tác đổi người/tự xếp.
- Theo dõi và so sánh tối đa ba cầu thủ; hộp thư có đánh dấu đã đọc/lọc chưa đọc.
- Thể lực hao sau trận và hồi theo ngày; tránh bỏ qua trận chưa đá; cầu thủ chấn thương không được tự chọn vào trận.
- Bỏ ngân sách €150M tự sinh khi nguồn thiếu dữ liệu. Career cũ giữ ngân sách đã có; Career mới có thể thiết lập trong Thêm.
- Precache trang Career và module; đăng ký service worker khi mở trực tiếp career.html. Tiến trình đã tải có thể chơi offline.
- Bố cục desktop có điều hướng bên trái; cho zoom; focus bàn phím, live status và reduced motion.

## Cách dùng

Mở trang cá nhân `/career.html` để chơi Career song song. Trang chính `/index.html` dành cho kết nối FC 27. Trong Career riêng, vào **Thêm → Xuất bản sao** để mang tiến trình sang thiết bị khác, rồi **Nhập bản sao**. Hiện chưa tự đồng bộ Career riêng giữa nhiều thiết bị.

Chạy local: `npm install --omit=dev`, `npm test`, `npm run preview`; mở `http://localhost:8790/career.html`. Cài đủ dev dependencies nếu chạy Electron bằng `npm start`.

## Giới hạn cần biết

Mô phỏng mới chưa đạt mức engine FC; Quick Sim vẫn dùng mô hình thống kê cũ, còn nút tua cuối một trận đang xem tiếp tục dùng mô phỏng không gian. Chưa có việt vị, hệ thống mùa mới và đàm phán hợp đồng đầy đủ. Hộp thư hiện vẫn lấy nội dung từ save gốc. Bảng dịch cũ vẫn được giữ và bổ sung, chưa thay toàn bộ bằng khóa dịch. Chưa thay cách ghép đôi/token của phần kết nối hoặc hệ thống cập nhật PC. Xem `simulation-research.md` để biết phạm vi kiểm chứng.

Các test chạy được đã qua; bốn test đối chiếu Live Editor vẫn SKIP do thiếu fixture. Chưa kiểm tra iPhone thật hoặc ứng dụng PC đang chạy cạnh game.
