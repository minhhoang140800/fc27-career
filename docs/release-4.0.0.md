# Career Deck 4.0.0

Career song song dùng chung giao diện và engine trên app PC, `index.html` và `career.html`. Lịch/BXH, thị trường, hợp đồng, hộp thư và công cụ overlay nằm trong cùng ứng dụng.

## Save và đồng bộ

- Chọn đúng tên file, không tự chuyển sang file khác có tên Career giống nhau.
- Mỗi file + SHA có nhánh IndexedDB riêng. Đổi save và mở lại bản gốc đều lưu nhánh hiện tại vào kho phục hồi.
- PC xuất JSON riêng cho từng save. Chọn Base không cần ghi một yêu cầu GitHub nếu snapshot đã có. Nhánh điện thoại đã chơi Milan không biến thành kết quả của save Daniel gốc.
- Sửa SHA cũ và thử lại khi GitHub trả 409/422. Đọc được JSON trên 1 MB.
- Reload lưu tiến độ, yêu cầu PC xuất lại save, danh sách snapshot và dữ liệu live; điện thoại đợi xác nhận hoàn tất, sau đó xóa cache PWA và tải lại. Cần app PC đang mở và token đã cấu hình để gửi yêu cầu từ điện thoại.
- Ngân sách và tiến độ Career đang chơi được giữ nguyên khi tải lại dữ liệu gốc. Tiến độ song song được lưu theo thiết bị; dùng Xuất/Nhập bản sao để chuyển tiến độ giữa thiết bị. Không công khai browser progress lên GitHub.
- Ghi trực tiếp kết quả/lệnh điện thoại vào FC 27 vẫn tắt.

## Dữ liệu save

| Capture EUR | Ngân sách đọc từ save |
|---|---:|
| Base | €315.349.746 |
| Qua một ngày, scouting €360k | €314.989.746 |
| Bán Diao, board cấp €92m | €408.021.746 |

Email Diao hiện đầy đủ giá bán €100m và phần được cấp €92m. Chênh lệch bản bán so với Base là €92.672.000; phần €672.000 còn lại là biến động thu chi khác, không tự gán toàn bộ cho phí di chuyển. Ngân sách đọc từ save đã bao gồm thu chi trong save nên không trừ thêm €77k lần nữa. Các file trên là các nhánh thử khác nhau; bản bán Diao không có mission scouting €360k.

Reader tài chính chỉ nhận layout `mnft` 3533 byte đã kiểm chứng, đúng team và SHA. Save cũ không phù hợp layout trả về chưa biết, không lấy tiền của save khác.

- Hai team sheet, mỗi sheet bốn phương án: giữ tọa độ, sơ đồ, đội hình, build-up, defensive depth, mã tactics và role/focus theo vị trí. Vai trò EA được ánh xạ sang các hành vi tương ứng trong engine riêng.
- Loanee đọc trực tiếp từ `msnl`; 17 cầu thủ của Real Madrid đang cho mượn ở ba capture mới. Tách họ thành mục cuối Squad Hub.
- Đọc vai trò trong đội từ `mtsp`; Zaïre-Emery là Rotation (3) trong cả Daniel, Base và bản Diao đã kiểm tra. Không có thay đổi trường này giữa ba file. Giữ thêm các preferred position và role code của cầu thủ; không tự gán một mức Role+/++ chưa giải mã.
- Hộp thư/tin nhắn được xuất theo từng save, sửa tham số tiền và tên HLV; hỗ trợ khác biệt chữ hoa/thường trong khóa localization.
- Loại cầu thủ học viện ở mọi bộ lọc thị trường và chặn mua/đổi họ tại engine.
- Tuổi tính theo ngày trong save thay cho đồng hồ máy tính.
- Bổ sung tên stage giải, phân biệt stage ID với league ID. Các giải đang chơi của Real Madrid hiển thị đúng UEFA Champions League, LALIGA, Supercopa, Copa và Super Cup.

## Giao diện

- Việt/Anh ở Thêm; vẫn dùng cấu hình ngôn ngữ cũ.
- Chạm header Squad Hub sắp xếp hai chiều: tên, vị trí, tuổi, HĐ, OVR, trận, bàn, kiến tạo, điểm, morale và form.
- Bỏ thanh hướng dẫn đổi người, OVR/thể lực tổng cuối sân, Hoàn tác/Tối ưu đội hình và các ghi chú được yêu cầu bỏ.
- Vòng chọn nét đứt. Thể lực dùng vòng quanh chân dung; morale dùng SVG tối giản, form dùng mũi tên. OVR có màu trung tính.
- Vị trí vàng chỉ báo không phù hợp sau khi xét cả vị trí phụ, chuẩn hóa LCB/RCB, LCM/RCM… Vòng thể lực vàng báo mức 50–74%.
- Dự bị và dự phòng đều là tile, dự phòng nằm ngay dưới dự bị.
- Cho phép pinch zoom tự nhiên của trình duyệt. Đã kiểm tra responsive 390×844 và desktop; chưa kiểm chứng thao tác hai ngón trên điện thoại vật lý.
- PC giữ chọn thư mục save, phím tắt, tay cầm, độ mờ, cập nhật và ẩn overlay.

## Kiểm chứng và bước tiếp

`npm test` đã qua: export, kỹ năng, ngân sách, season rollover, resume, thay người, shot/save/goal, phân phối bóng thủ môn, restart, chiến thuật và 2.000 trận. Kiểm tra lại capture v4, tuổi, role, loan, đọc email, Base, bảo toàn hash file nguồn. Bốn bài kiểm tra fixture cũ được skip vì thiếu `test-data/fixtures/payload_*.bin`.

Đã thử app Electron với hồ sơ riêng: đọc Base €315,3m và chuyển sang Diao €408m. Đã thử web: đổi người cả hai thứ tự, sort tăng/giảm, Việt/Anh, tám chiến thuật, Base chưa đá Milan, thị trường không có academy, tách loan và email Diao. Game FC 27 không chạy lúc kiểm tra cuối nên chưa xác nhận trực tiếp các thay đổi trong game; không có file save EA nào bị ghi.

Simulation vẫn là engine riêng, không phải mã hoặc engine EA. Hướng tối ưu tiếp theo: đối chiếu cùng đội hình/tactics với nhiều trận FC thực tế bằng xG, shot map, possession và pass completion; bổ sung familiarity Role+/++ khi giải mã chắc chắn; làm replay/debug đường chạy để kiểm chứng cự ly và chuyển trạng thái; tách sim nền sang worker nếu benchmark trên điện thoại cho thấy giật.

Tham khảo hành vi role/focus/familiarity: [EA FC IQ Deep Dive](https://www.ea.com/it/games/ea-sports-fc/fc-25/news/pitch-notes-fc-25-fc-iq-deep-dive). Steering tham khảo trước đây từ soccer-js giữ attribution và giấy phép MIT trong `docs/third-party/soccer-js-LICENSE.txt`.

## Chỉnh sửa giao diện bổ sung

- Gộp sơ đồ/team sheet/chiến thuật thành một hàng. Thẻ Tài chính mở Tổng quan, Giao dịch, Ngân sách; menu Mua bán vẫn mở TTCN.
- Đưa lịch ba trận vào ô cũ của Hộp thư, dùng logo đối thủ và ngày/tháng. Hộp thư xuống dưới, MXH ở cuối trang.
- Tài chính phân biệt biến động sau mốc save gốc với thông báo PC. Hiển thị riêng chi phí di chuyển và tuyển trạch trẻ đọc được từ save; chưa có reader đủ chắc cho toàn bộ doanh thu/lợi nhuận mùa PC nên không tự dựng các tổng này.
- Copa và các cúp loại trực tiếp hiển thị nhánh theo vòng. Khi save chưa bốc thăm, hiện nhánh chờ; không tự ghép cặp các đội trong bảng dữ liệu giải.
- Lịch sử email/tin nhắn nhập từ PC được đánh dấu đã đọc khi nâng cấp, giữ dữ liệu đọc cục bộ; có Đọc tất cả và số chưa đọc rõ ràng. Đây là cách nhập lịch sử, không phải ghi cờ đã đọc ngược vào save EA.
- Việt hóa nhãn quản lý đội bóng, vai trò/focus, tài chính, nhánh đấu và các mẫu email hiện có (giữ Nguyên văn để đối chiếu). Nội dung hội thoại/bài đăng chưa có bản dịch giữ nguyên văn game. Bỏ toast số trận khác đã mô phỏng.

Bản chốt 4.0.1: tuần tự hóa tác vụ xuất snapshot và chặn xử lý lặp cùng một yêu cầu khi timer PC chạy lại; tăng thời gian chờ force sync để đủ xuất lại các save lớn.
