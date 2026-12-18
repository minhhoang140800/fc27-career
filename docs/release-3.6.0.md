# Career Deck 3.6.0 — chuyển mùa và engine chung

## Đã hoàn thành

- Sim nhanh, trận trực tiếp và tua cuối trận dùng cùng engine không gian, cùng khởi tạo đội hình, seed, chiến thuật, thay người và thẻ đỏ. Cùng đầu vào và không can thiệp khác nhau trong trận sẽ có cùng kết quả/thống kê.
- Giao diện gọi tick của engine; không còn lớp mô phỏng độc lập tạo kết quả khác. Engine tự xử lý cầu thủ mới vào sân, người bị đuổi và thủ môn tạm thời.
- Cân chỉnh cơ hội theo chất lượng đội, người sút/thủ môn, góc và khoảng cách; tắc bóng có xét chênh lệch kỹ năng.
- Chuyển mùa: lưu bản sao trước khi kết thúc; hoàn thành các trận còn lại của thế giới; lưu bảng tổng kết, kết quả và thống kê mùa cũ; tạo lịch mới, đặt lại BXH/thống kê; tăng tuổi và hồi thể lực. Tiền và chuyển nhượng được giữ, không tự sinh thưởng ngân sách.
- Thêm **Thêm → Lịch sử mùa giải** để xem BXH các mùa trước.
- Lịch mới dùng ID riêng, giữ thông tin save gốc. Career có lịch tự tạo được đánh dấu không tương thích ghi thẳng về save gốc.
- Không cho chuyển mùa khi còn trận của bạn hoặc trận đang chơi. Không bỏ sót các trận khác trong cùng ngày khi chuyển sang ngày tiếp theo.
- Tua nhiều ngày có hiển thị tiến độ và nhường thời gian cho giao diện; kết thúc mùa cũng chạy theo từng đợt.
- Tăng cache PWA và bổ sung module mùa giải vào danh sách triển khai/cập nhật.

## Cách dùng

Chơi hết các trận của bạn, rồi bấm **Chuyển sang mùa mới** trên Trung tâm. App sẽ xử lý các trận còn lại, lưu tổng kết và bắt đầu ngày 01/07 của mùa kế tiếp. Với nhiều giải đấu, bước kết thúc mùa có thể mất một lúc; tiến độ được hiển thị trên nút. Nhánh trước khi chuyển mùa nằm trong **Thêm → Các nhánh đã lưu**.

Save điện thoại cũ tiếp tục dùng được, không tự nhận đè save PC mới. Trận dang dở cũ vẫn khôi phục được; các trận mới dùng engine 3.6. Muốn đối chiếu Sim nhanh/trực tiếp, dùng cùng Career trước trận, đội hình và chiến thuật; thay người hoặc chỉnh chiến thuật giữa trận có thể làm kết quả khác.

## Phạm vi chuyển mùa

Nhận diện các giải vòng tròn có lịch đủ mọi cặp, một hoặc hai lượt, từ 8 đến 24 đội. Giữ nguyên thành phần CLB; sinh lịch tháng 8–5, bắt đầu mùa ngày 01/07. Không dựng lại cúp, vòng Swiss, vòng loại quốc tế, thăng/xuống hạng hoặc lịch mùa theo năm dương lịch. Các giải không được nhận diện sẽ không cho chuyển mùa. Đây là lịch riêng của Career song song, không phải bản sao lịch FC chính thức.

Lịch cúp có sẵn trong mùa nhập từ save vẫn có thể chơi/mô phỏng. Từ mùa tự tạo, hiện chỉ có các giải vòng tròn được nhận diện. Gia hạn hợp đồng, phát triển cầu thủ chi tiết và đồng bộ nhiều thiết bị chưa được bổ sung trong bản này.

## Kiểm thử

- Bộ `npm test` hoàn tất thành công, gồm selftest đọc save thật và test tin nhắn.
- 2.000 trận cùng engine: trung bình 2,6695 bàn/trận trong mẫu La Liga.
- 12 đối chiếu live/quick/headless: sự kiện và dòng thống kê cầu thủ khớp; có checkpoint giữa phút, sân nhà/sân khách và trận CPU.
- Hai mùa liên tiếp với mô phỏng thật: lịch, tổng bàn thắng/bàn thua, số trận, tổng kết, reset thống kê và lưu/đọc lại đều qua.
- Lịch 8, 15, 18, 20, 22, 24 đội: không trùng đối thủ/lượt, không một đội đá hai trận trong cùng vòng.
- Trình duyệt: nhập bản sao cuối mùa → chuyển mùa → lịch/BXH mới → mở tổng kết cũ; không thấy lỗi JS trong luồng này.
- Bốn nhóm so sánh byte với Live Editor vẫn SKIP vì thiếu `test-data/fixtures/payload_*.bin`. Chưa kiểm chứng iPhone thật.

**Ghi save PC vẫn tắt ở cả mobile và PC.** Không có thay đổi tự động nào vào file save FC 27.
