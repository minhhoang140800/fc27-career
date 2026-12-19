# Career Deck 3.8.0 — sửa simulation và thay người

Nguồn sửa: `D:\Career Deck`. Ngày: 18/12/2026.

## Các lỗi đã sửa

| Vấn đề | Nguyên nhân | Hành vi mới |
| --- | --- | --- |
| Bóng vào khung thành nhưng thông báo cứu thua | Kết quả sút được áp dụng ngay; bóng bị đặt sát vạch gôn cho cả bàn thắng và cứu thua | Cú sút có hành trình. Bàn thắng/cứu thua chỉ phát ra khi bóng đến đích. Điểm cứu thua ở trước vạch gôn; bóng đẩy ra đi ra ngoài cột dọc. Cú sút cự ly gần không bay ngược về phía thủ môn. |
| Thủ môn phát bóng liên tục trúng tiền đạo đứng đợi | Ưu tiên tiến về trước, thiếu chấm điểm rủi ro đường chuyền; đối thủ được áp sát khi thủ môn đang giữ bóng | Ưu tiên hậu vệ thoáng, đánh giá khả năng cắt đường chuyền theo thời gian bóng đến. Bảo vệ thủ môn đang giữ bóng, dọn đối phương ra khỏi vòng cấm khi phát bóng lên. |
| Cầu thủ chạy sai ý đồ đội hình | Dịch chuyển khối đội không đối xứng; vị trí thay đổi trên bảng chưa truyền xuống engine | Mỗi vị trí có mốc và vai trò; mức chiến thuật thay đổi độ cao, chiều rộng và số người pressing. Đổi vị trí trong trận cập nhật mốc engine. Người vào sân nhận vị trí/vai trò của người ra. |
| Chọn dự bị trước rồi chọn cầu thủ trên sân không cập nhật hình | `clear()` xóa `pick` trước khi `refresh(pick)` đọc nó | Vẽ lại bảng từ đội hình đã thay thật; cả hai chiều chọn đều hoạt động. Cầu thủ đã ra sân không quay lại danh sách dự bị. |
| Phạt góc/đá phạt chỉ là thông báo hoặc không xuất hiện | Engine không phát sinh và không có trạng thái restart riêng | Bóng bị chặn hoặc thủ môn đẩy ra hết biên ngang tạo phạt góc, có người đá và bóng bổng vào vòng cấm. Tắc bóng phạm lỗi tạo đá phạt/phạt đền; đá phạt gần gôn có hàng rào. Sút chệch dẫn tới phát bóng lên. |
| Bóng xuyên hậu vệ / tự vào chân người nhận xa bóng | Chỉ kiểm tra điểm cuối mỗi tick, tự gán chủ bóng khi chuyền xong | Kiểm tra cả đoạn bóng đi qua; chỉ nhận bóng khi trong tầm. Bóng ngoài tầm trở thành bóng tự do để tranh chấp. |
| Tỷ số và diễn biến chậm hơn hình ảnh | Hai bộ hẹn giờ độc lập; sự kiện chỉ cập nhật cuối phút | Một bộ hẹn giờ tick điều khiển trận xem trực tiếp. Tỷ số/diễn biến nhận sự kiện ngay tick xảy ra; số thứ tự chống lặp khi hết phút/khôi phục. |
| Khôi phục trận hiển thị 0/5 dù đã thay người | Chuỗi HTML viết cứng 0/5 | Khôi phục số lượt thật và diễn biến đã lưu. |

Thẻ được gắn với tình huống phạm lỗi thực tế thay vì phát ngẫu nhiên ở cuối phút. Việc xác định việt vị cơ bản chụp vị trí lúc chuyền và xử lý khi người nhận tham gia; AI hỗ trợ chạy phía dưới hàng thủ.

## Nguồn tham khảo và phần tái sử dụng

- [soccer-js](https://github.com/haeretici/soccer-js), commit `38970e0dade0865078c9e84bc1ecfd72aaa02fde`: đọc `steering.js`, `pass_safety.js`, `support_spots.js`. Đã chuyển/adapt hai hàm `interposePoint` và `separation` sang hệ tọa độ của Career Deck. Giữ ghi công trong `career-motion.js` và toàn bộ giấy phép MIT ở `docs/third-party/soccer-js-LICENSE.txt`; danh sách triển khai web cũng mang theo giấy phép.
- [footballSimulationEngine](https://github.com/GallagherAiden/footballSimulationEngine): phương án engine Node theo từng lượt, MIT. Chưa tích hợp; thay toàn bộ engine đòi hỏi adapter dữ liệu, checkpoint và kiểm chứng lại cả Career.
- [TouchLines](https://github.com/brenosss/touchlines): tham khảo hướng kiến trúc từ README. AGPL-3.0, không nhập mã vào bản này.
- [EA FC27 Gameplay](https://www.ea.com/games/ea-sports-fc/fc-27/features/fc-27-gameplay): mục tiêu tham khảo về nhận biết khoảng trống, chạy hỗ trợ và phạt góc. Tài liệu tính năng không cung cấp thuật toán sim gốc.

Không đưa mã nguồn FC Universe hoặc EA vào project. Engine này vẫn là mô phỏng 2D có xác suất, chưa phải bản tái tạo 1:1 simulation của FC27.

## Kiểm thử

- `npm test`: các nhóm hiện có và nhóm mới `mobile/career-motion.test.mjs`.
- Tình huống riêng: hành trình sút/bàn/cứu thua, tiếp tục từ checkpoint giữa đường bóng, đẩy bóng ra ngoài cột dọc, phát bóng tránh tiền đạo chờ sẵn, bảo vệ thủ môn, chặn đường chuyền giữa hai tick, người nhận ngoài tầm, việt vị, corner/free kick/penalty hai hướng sân, tác động chiến thuật, giao bóng xóa kiến tạo cũ, thay người giữ vai trò, đổi vị trí, thẻ gắn với lỗi.
- 12 cặp trận trực tiếp/Quick Sim/headless với seed giống nhau, có checkpoint và lịch tick khác nhau: sự kiện và kết quả giống nhau.
- Bộ 2.000 trận La Liga: 2,464 bàn/trận ở bản cuối. Đội mạnh thắng khoảng 64,9%, đội yếu thắng khoảng 12,8% trong 1.050 trận lệch OVR ít nhất 3. Đây là kiểm thử hồi quy trên dữ liệu mẫu, không chứng minh độ chân thực với mọi đội.
- Test 30 trận dùng bộ dựng vị trí production; bỏ bộ dựng giả cũ đặt tiền vệ thứ năm ở ngoài sân. Giữ nguyên ngưỡng kiểm tra bàn thắng.
- Trình duyệt: desktop và 390×844; thay người theo hai chiều; tải lại và tiếp tục với đúng người vào sân/bộ đếm; tua cuối trận, thống kê và lưu kết quả. Trận kiểm tra UI có 9 phạt góc và 7 đá phạt. Không thấy lỗi JavaScript trong console khi kiểm tra.
- Bốn nhóm so sánh dữ liệu Live Editor vẫn `SKIP` vì thiếu `test-data/fixtures/payload_*.bin`. Chưa test iPhone thật hoặc đối chiếu trận Tactical View trong FC27; game đang mở không đồng nghĩa đã kiểm chứng hai engine tương đương.

## Hướng tối ưu tiếp theo, theo thứ tự ưu tiên

1. **Xuất chỉ số kỹ năng thật từ save:** tốc độ, tăng tốc, chuyền, tầm nhìn, chọn vị trí, dứt điểm, đánh đầu, phản xạ và phát bóng GK. Hiện nhiều quyết định còn dựa vào OVR + thể lực nên cầu thủ thiếu cá tính. Cần kiểm tra schema trước khi đổi định dạng dữ liệu PC/điện thoại.
2. **Bổ sung ý đồ chiến thuật riêng:** đội hình khi có/không bóng, cự ly các tuyến, hậu vệ chồng biên, tiền vệ giữ vị trí, tiền đạo làm tường/chạy sau lưng; lựa chọn build-up, pressing, width/depth riêng. Thanh năm mức hiện tại chưa biểu diễn hết các tổ hợp này.
3. **Vật lý và luật đầy đủ:** trạng thái bóng tự do với vận tốc/ma sát, sai số chuyền và ném biên phát sinh từ bóng ra sân, bóng bật cột và rebound ở trong sân, tranh chấp trên không/đánh đầu, luật việt vị trì hoãn, lợi thế, bù giờ/đổi hiệp. Bản này có độ cao đơn giản cho đường tạt và trạng thái throw-in, chưa có toàn bộ các cơ chế trên.
4. **Hiệu chỉnh bằng dữ liệu đối chứng:** cố định đội hình và chiến thuật; thu nhiều trận sim FC27 và so phân phối bàn, sút, xG, chuyền thành công, kiểm soát, fouls, corners, vị trí chạm bóng. Tách bộ hiệu chỉnh khỏi bộ đánh giá; lưu replay seed và đường đi để xem lại ca lỗi.
5. **Tốc độ và đồ họa:** chạy Quick Sim/các trận nền trong Web Worker, nội suy hình ở 60 FPS giữa các tick logic cố định; cache lookup cầu thủ/đối thủ theo tick để giảm sort/lọc lặp. Chỉ cần spatial grid khi tăng nhiều agent hoặc profiling cho thấy vòng lặp 22 cầu thủ là nút thắt. Tránh đổi chất lượng engine của Quick Sim vì hiện nó đã thống nhất với trận trực tiếp.

## Cách chạy và cập nhật

`npm run preview` phục vụ bản mẫu ở `http://127.0.0.1:8790/career.html` (hoặc `node tools/preview.mjs 8897` nếu cổng đã được dùng). Trong đợt này bản xem thử được mở ở cổng 8897, là origin thử riêng với dữ liệu mẫu.

Tiến trình và ngân sách Career đã có vẫn nằm trong IndexedDB/APPDATA; không xóa/reset hoặc tạo đè Career khi cập nhật. Hai cờ ghi save FC27 vẫn false. Chưa triển khai mã lên GitHub Pages; cần dùng quy trình triển khai hiện có nếu muốn cập nhật điện thoại từ web công khai.

Bản Electron cũ được phát hiện chạy từ `C:\Users\Minh Hoang\.gemini\antigravity\scratch\fc-career-overlay`, package 3.4.0. Việc đồng bộ file trên đĩa cần khởi động lại app để nạp mã PC mới; web local mới chỉ cần tải lại trang. Không đóng game để làm việc này.


Đã đồng bộ 78 file trong app-manifest sang thư mục app đang chạy, kiểm tra SHA-256 từng file, giữ nguyên overlay-config.json trong APPDATA. Đã chạy kiểm thử tình huống từ thư mục app bằng dữ liệu mẫu ở nguồn (thư mục app cũ không có career-state.json test). Mã PC đang nằm trong bộ nhớ của tiến trình cũ cần khởi động lại để nhận bản mới.


Rà soát xuất project: đã sửa lỗi công cụ đưa manifest cũ vào danh sách tự băm và băm CHUYEN-MAY.md trước khi ghi đè nội dung. Manifest mới không tự liệt kê nó, liệt kê hướng dẫn sinh ra với hash cuối cùng, và kiểm tra lại toàn bộ file sau khi xuất.

