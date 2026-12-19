# Career Deck 3.9.0 — kỹ năng thật và chiến thuật chi tiết

## Đã hoàn thành

- Đọc trực tiếp **34 trường kỹ năng** trong bảng `players` của save FC27. Bộ mẫu có 22.371 cầu thủ, đủ cả 34 trường cho từng cầu thủ. Không lấy chỉ số từ roster trên mạng hoặc suy kỹ năng thật từ OVR.
- Dữ liệu giữ nguyên 17 cột cầu thủ cũ, thêm vector ở cột 17 và `skillSchema` mô tả thứ tự. Dữ liệu mẫu tăng từ khoảng 2,4 MB lên 4,7 MB; vector tránh lặp 34 tên trường cho từng người.
- PC dùng `exportSchema=2`: sau khi cập nhật, bộ đồng bộ nhận biết cần xuất lại kỹ năng kể cả khi SHA của save chưa đổi. Các cổng kiểm tra ngân sách vẫn được giữ.
- Engine giữ kỹ năng riêng cho từng cầu thủ, cả dự bị. Người vào sân nhận **vai trò/vị trí**, đồng thời sử dụng **kỹ năng của chính mình**.

| Nhóm kỹ năng từ save | Tác động trong engine |
| --- | --- |
| Tốc độ, tăng tốc, linh hoạt | Tốc độ tối đa, phản ứng chuyển hướng/gia tốc |
| Phản ứng, khống chế, rê bóng, thăng bằng | Thời gian quyết định, tầm nhận bóng, dẫn bóng tránh đối thủ và giữ bóng khi tranh chấp |
| Chuyền ngắn/dài, tầm nhìn, tạt bóng | Chọn đường chuyền, đón chạy sau lưng, tốc độ bóng, sai số điểm đến, đường tạt |
| Dứt điểm, bình tĩnh, sút xa, lực sút | Xác suất cú sút và tốc độ bóng |
| Vô lê, đánh đầu, bật nhảy, sức mạnh | Tranh chấp bóng bổng và lựa chọn đánh đầu/vô lê khi đón đường tạt |
| Chọn vị trí, nhận thức phòng ngự, cắt bóng | Chạy hỗ trợ dưới hàng việt vị, giữ vị trí giữa người và gôn, tầm cắt đường chuyền |
| Tắc bóng, xoạc bóng, quyết liệt | Tranh chấp chân/bám đuổi phía sau và nguy cơ phạm lỗi |
| Sức bền | Mức tiêu hao thể lực, ảnh hưởng tiếp đến tốc độ |
| Penalty, đá phạt, độ xoáy | Chọn người đá, chất lượng penalty/đá phạt và người thực hiện phạt góc |
| GK bay người, bắt bóng, phát bóng, phản xạ, vị trí | Xác suất cứu thua, bắt dính/đẩy ra, phát bóng, tầm nhận bóng và vị trí thủ môn |

## Chiến thuật và vai trò

Trong **Chuẩn bị trận** hoặc **Trong trận**, bấm **Chiến thuật & vai trò**:

- Triển khai: **Cân bằng / Chuyền ngắn / Phản công**. Chuyền ngắn ưu tiên cự ly gần và hỗ trợ; phản công tăng chạy vượt tuyến sau khi giành bóng. Tiền đạo chạy sau lưng có điểm nhận chuyền dẫn về khoảng trống phía trước.
- Pressing: **Khối thấp / Cân bằng / Pressing cao**. Khối thấp chỉ áp sát trong vùng phòng ngự; pressing cao cho hai người gây sức ép.
- **Độ rộng, độ cao hàng thủ, nhịp độ:** điều chỉnh riêng, thang 0–100.
- 17 vai trò phù hợp từng vị trí: thủ môn/thủ môn quét; hậu vệ giữ vị trí/trung vệ triển khai; hậu vệ biên giữ vị trí/chồng biên/bó giữa; mỏ neo/kiến thiết lùi sâu/con thoi/sáng tạo/xâm nhập; bám biên/cắt vào trong; tiền đạo chạy sau lưng/làm tường/số 9 lùi sâu.

Vai trò thay đổi đích chạy, độ cao và làn hoạt động; các vai trò kiến thiết/làm tường được ưu tiên hỗ trợ nhận bóng. Đường tạt mở ra tranh chấp trên không; người thắng có thể đánh đầu hoặc vô lê. Bản này không có chỉ số Role+/Role++ hay toàn bộ Focus chính thức của EA.

Thể lực có chi phí pressing/nhịp độ và sức bền. Lưu trung bình mức gắng sức theo thời gian, kể cả cầu thủ đã thay ra hoặc bị đuổi: đổi sang pressing thấp cuối trận không xóa chi phí đã phát sinh.

## Career đang chơi

- Cùng save gốc: tự bổ sung kỹ năng khi tải lại dữ liệu, giữ nguyên ngày, tiền, kết quả, chuyển nhượng, đội hình và thể lực hiện tại.
- Save PC đã thay đổi: vào **Thêm → Nạp kỹ năng từ save PC mới nhất**. Xem tên/ngày nguồn rồi nạp; app lưu bản sao Career trước và chỉ ghép kỹ năng theo cầu thủ đang có. Không tự đổi CLB, OVR, tiến trình hoặc số dư sang save mới. Nguồn phải cùng CLB của người chơi.
- Trận đang dở giữ snapshot đã khởi tạo. Kỹ năng mới trong Career được dùng cho các trận tiếp theo.
- Dữ liệu cũ hoặc thiếu trường vẫn chạy bằng giá trị dự phòng từ OVR. Thẻ cầu thủ hiển thị rõ số kỹ năng thật có trong dữ liệu, không trình bày giá trị dự phòng thành chỉ số đã đọc từ save.
- Cả hai cờ ghi save PC tiếp tục **false**. File game gốc không bị sửa.

## Kiểm chứng

- Đối chiếu **760.614 giá trị** với bảng `players` đọc riêng từ save: tất cả khớp. Kiểm tra riêng tốc độ/dứt điểm Mbappé, phản xạ Courtois và hash file save trước/sau.
- Tình huống cùng OVR nhưng khác tốc độ/gia tốc, dứt điểm/GK, sai số chuyền, tắc bóng, bóng bổng: hành vi/kết quả thay đổi theo kỹ năng.
- Đối chứng vai trò số 9 lùi sâu và chạy sau lưng; hậu vệ chồng biên và bó giữa; độ rộng/độ cao; sức bền/pressing; 8 cặp trận chuyền ngắn/phản công cho cự ly chuyền khác nhau.
- Checkpoint giữ nguyên kỹ năng, chiến thuật, vai trò và khối lượng vận động; đổi người giữ vai trò nhưng đổi đúng bộ kỹ năng. 12 so sánh Live/Quick/Headless vẫn nhất quán.
- **2.000 trận La Liga dùng kỹ năng thật:** 2,5435 bàn/trận. Trong 1.050 trận lệch OVR ít nhất 3, đội cao hơn thắng 42,86%, đội thấp hơn thắng 30,10%, hòa 27,05%. Đây là số liệu hồi quy trên bộ mẫu, không phải chứng minh độ chân thực tương đương FC27.
- `npm test` đã qua; các kiểm tra nguồn ngân sách, chuyển mùa, nội dung tin nhắn và xuất save vẫn chạy. Bốn nhóm đối chiếu Live Editor còn SKIP do thiếu `test-data/fixtures/payload_*.bin`.
- Trình duyệt desktop và 390×844: kỹ năng 34/34, sửa chiến thuật/vai trò trước và trong trận, khôi phục sau reload, kết thúc trận, nạp kỹ năng và tạo bản sao. Không thấy lỗi JavaScript trong các lượt kiểm tra.
- Chưa đối chiếu Tactical View trong game hoặc test iPhone thật. Engine vẫn là mô phỏng 2D có xác suất; CPU chưa có HLV tự đổi kế hoạch theo tỉ số, và chưa có đầy đủ physics/Focus/PlayStyles của FC27.

## Tham khảo

[EA FC27 Gameplay Deep Dive](https://www.ea.com/games/ea-sports-fc/fc-27/news/pitch-notes-fc27-gameplay-deep-dive) được dùng để tham khảo mục tiêu về chạy vào khoảng trống và vai trò. Đây không phải công thức engine của EA. Phần steering MIT kế thừa từ 3.8 giữ nguyên ghi công/giấy phép soccer-js.

## Chạy và bàn giao

Nguồn: `D:\Career Deck`. Bản thử: `http://127.0.0.1:8897/career.html` (dữ liệu mẫu, origin thử riêng). App PC cần mở lại để nạp bộ xuất schema mới. Web local tải lại trang; bản điện thoại từ GitHub Pages cần quy trình triển khai web hiện có.

Module mới đã được đăng ký ở PWA shell, danh sách triển khai web và app-manifest. Dữ liệu test, Settings/save gốc và node_modules chỉ nằm trong bản xuất cục bộ, không được công khai lên GitHub.

Xem thêm [đối chiếu save ngân sách mới](budget-capture-2026-12-19.md).
