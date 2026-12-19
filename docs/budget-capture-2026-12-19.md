# Đối chiếu ngân sách — save test ngày 19/12/2026

Người dùng cung cấp hai Career save và một Settings, cho biết save mới đã qua thêm một ngày và chi 360k scouting cầu thủ trẻ. Đã đọc bản gốc và kiểm tra SHA-256; không ghi vào thư mục settings.

| File | Tên trong save | Ngày game |
| --- | --- | --- |
| `CmMgrC20261219003145983` | Base | 21/11/2028 |
| `CmMgrC20261219003348928` | Base sim 1 day minus 360k | 22/11/2028 |
| `Settings20261219003207013` | Settings/profile | Không dùng bộ giải mã Career cho file này |

## Kết quả có bằng chứng

- CLB người chơi trong cả hai Career là Real Madrid (`teamid=243`).
- Bảng `career_scoutmission`: từ 0 sang 1 nhiệm vụ. Bản mới có `missioncost=360`, `durationid=2`, `returningdate=20290821`. Với thao tác được cung cấp, trường chi phí này dùng đơn vị nghìn: **360 tương ứng 360.000**.
- Khối `mnft` dài 3.533 byte trong cả hai file, nhưng vị trí tuyệt đối đã dịch từ 8.545.657 sang 8.537.759. So sánh toàn payload ở cùng offset sẽ cho kết luận sai.
- Một trường u64 little-endian tại **mnft + 2.015** giảm từ **315.349.746 xuống 314.989.746**, đúng **360.000**. Có mã CLB 243 tại mnft + 2.043, cách trường này 28 byte.
- Một trường tổng khác tại mnft + 155 tăng từ 0 lên 360.000. Có bản ghi chi tiêu mới mang giá trị 360.000 trong cùng khối.
- Hai file còn thay đổi kết quả trận, lịch, nhiệm vụ và phát triển cầu thủ: 1.232 cầu thủ có ít nhất một trong 34 kỹ năng thay đổi, 203 cầu thủ đổi OVR. Cặp này không chỉ có một biến scouting; do đó không gán ý nghĩa cho mọi số chênh lệch tiền một cách tự động.

## Điều chưa chốt

Trường 315.349.746 → 314.989.746 là **ứng viên rất mạnh cho ngân sách khả dụng**, nhờ mức giảm đúng thao tác và vị trí gần mã CLB. Vẫn cần đối chiếu số ngân sách/đơn vị tiền hiển thị trong game để chốt ý nghĩa. Game đã không còn mở khi kiểm tra inventory desktop ở thời điểm đối chiếu.

Không tìm thấy marker tài chính `mnft` trong Settings. File này không có cùng layout nén toàn Career; không dùng lỗi giải mã Settings làm lý do đoán currency. Chưa xác nhận đơn vị tiền từ Settings.

**Chưa bật nguồn ngân sách tự động từ offset này.** Bộ đọc hiện có vẫn yêu cầu nguồn Live Editor đã khớp save; số dư Career đang chơi được giữ nguyên. Một offset tương đối trên một cặp cùng Career chưa đủ để khẳng định dùng được cho mọi CLB/lịch sử tài chính.

## Công cụ và kiểm thử có thể chạy lại

```powershell
node tools/inspect-budget.mjs <save-trước> <save-sau>
node tools/budget-capture.test.mjs
```

Công cụ chỉ đọc, định vị `mnft` theo marker và dò ứng viên gần mã CLB. Kết quả được đánh dấu `candidate`, không cấp làm số dư khởi tạo.

Bản test cục bộ nằm ở `test-data/budget-capture/`. Test xác nhận ngày +1, nhiệm vụ mới 360k, chênh lệch -360.000 và hash file không đổi. Các file đó không nằm trong danh sách triển khai web/app.

SHA-256 của bản gốc:

- Trước: `4e4a89b41874c729d3af5bda1390b48c342c3325494fb7395978eef39d5d821a`
- Sau: `8c9e152c00cab5c4593759611760f37e127aaa503a8009043cf0f104c1a53756`
- Settings: `026e681919e81de55aaceb77e06bb80f20784cc1a95c020fcc8ef9bf2a42d3d5`
