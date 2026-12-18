# Career Deck 3.7.0 — ngân sách khởi đầu và xuất project

## Ngân sách từ Live Editor

- Lua ưu tiên `GetUserTransferBudget()`, dự phòng `GetTransferBudget()`. Không gọi hàm Set ngân sách. Trường hợp không có API hoặc giá trị lỗi được ghi vào log thay vì âm thầm bỏ qua.
- Lua xuất ngân sách và thời điểm/API đã đọc. Bộ xuất PC chỉ nhận khi cùng CLB, cùng ngày game, khớp toàn bộ danh sách cầu thủ và thời điểm đọc cách thời gian lưu file không quá 120 giây. Đây là đối chiếu ngữ cảnh/thời gian, không phải chứng thực định danh save từ Live Editor.
- Giá trị được gắn với SHA-1 của save đã chọn. App PC giữ bản đọc hợp lệ đó cho cùng SHA, kể cả khi file live sau này thay đổi hoặc không còn. Khi chưa có ngân sách, PC có thể thử gửi bổ sung dù file save chưa đổi.
- `career-state.json` có `budget` và `budgetSource`. Một Career mới nhận ngân sách nếu thông tin nguồn khớp save/CLB/ngày và giá trị hợp lệ.
- Career đã lưu được mở nguyên trạng: không cập nhật số dư, giao dịch, ngày hay kết quả từ ngân sách PC mới. Tạo nhánh mới từ save PC vẫn lưu nhánh cũ trước khi chuyển.
- Bỏ cơ chế ghép ngân sách rời từ `career-data.json` trên điện thoại, tránh lấy ngân sách của save khác.

## Cách lấy ngân sách thật

1. Cập nhật project PC/Lua lên 3.7.0 và khởi động lại Career Deck. Lua bridge cập nhật nằm trong `lua/fc_overlay_sync.lua`; cài/chạy bản đó trong FC 27 Live Editor nếu bạn quản lý Lua thủ công.
2. Mở đúng Career bằng Live Editor, lưu game một lần và giữ Career Deck đang mở để xuất/đồng bộ dữ liệu. Đọc ngân sách và lưu file cần gần nhau trong 120 giây.
3. Trên điện thoại, tạo Career song song/nhánh mới từ save PC. Ngân sách được dùng làm mốc ban đầu. Career đang chơi giữ nguyên số dư; có thể xuất bản sao trước khi thử nhánh mới.

Nếu chưa nhận được: xem log `Career Deck budget unavailable`, xác nhận đúng phiên bản Lua, CLB/ngày/đội hình và thao tác lưu game. App không tự lấy `clubworth` hay ngân sách mặc định để thay thế. Chưa xác minh giá trị hiển thị trong game khi dùng đơn vị tiền khác EUR.

## Xuất toàn bộ project

`npm run export:project -- "D:\thu-muc-xuat"`

Mỗi lần chạy tạo folder riêng có phiên bản và thời gian, gồm mã nguồn, Lua, dữ liệu test và các thư viện hiện có trong node_modules. Mỗi file được đối chiếu SHA-256 với nguồn ngay sau khi chép; manifest nằm ở `EXPORT-MANIFEST.json`. Có `CHUYEN-MAY.md` hướng dẫn chạy. Electron có thể cần tải lại trên máy khác bằng `npm install`.

Cấu hình ngoài project trong APPDATA và token không được lấy vào bản xuất. Tiến trình điện thoại nằm trong trình duyệt: chuyển bằng Thêm → Xuất/Nhập bản sao. Bản xuất có dữ liệu chơi cục bộ; dữ liệu này không được đẩy vào repo công khai.

## Kiểm thử và giới hạn

- Test ngân sách có kiểm tra số 0, số lỗi, thời gian, CLB, ngày, đội hình, gắn SHA, cache khác save và giữ nguyên Career đã chơi.
- Test tích hợp trên save thật bằng bản live giả lập: ngân sách đi xuyên suốt đến Career mới; save gốc không đổi byte.
- Lua được kiểm tra cú pháp và chạy với API giả lập: tên hàm mới/cũ, fallback, số 0, lỗi, NaN và tràn giới hạn đều qua.
- Bộ test đầy đủ của dự án được chạy lại. Bốn nhóm đối chiếu Live Editor vẫn SKIP vì chưa có fixture.
- Chưa chạy trực tiếp trong FC 27/Live Editor trên máy này; việc API thực tế có trả ngân sách đúng hay không còn cần kiểm chứng khi mở game.

**Ghi save PC vẫn tắt ở cả hai phía.** Bản cập nhật chỉ đọc ngân sách để khởi tạo Career riêng.
