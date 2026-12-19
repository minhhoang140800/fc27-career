# 4.0.3 — Hoàn tác và khôi phục Career

More có Hoàn tác, Làm lại và Hủy mọi thay đổi của Career này. Đã bỏ Inbox, New branch, Reopen, nhập ngân sách thủ công và đường dẫn điều chỉnh tiền trong tab tài chính. Thể lực trong hồ sơ hiển thị số nguyên.

Lịch sử bắt đầu ghi từ bản này, lưu trên thiết bị theo đúng file và SHA của save gốc. Giữ tối đa 25 bước và khoảng 6 MB bản vá, không nhân bản toàn bộ dữ liệu cầu thủ cho mỗi thao tác. Thay đổi mới xóa nhánh redo. Lưu Career hiện tại, nhánh Career và lịch sử trong cùng một giao dịch IndexedDB; giao dịch lỗi không để lại trạng thái lưu một nửa. Không hoàn tác khi có trận đang dở, không áp lịch sử thuộc save khác hoặc đã lệch dữ liệu.

Hoàn tác phục hồi các thay đổi gồm đội hình, chiến thuật, tiền, chuyển nhượng, kết quả, ngày chơi, thể lực và RNG. Metadata tham chiếu như PlayStyles không bị quay về dữ liệu cũ. Lịch sử không được gửi lên GitHub.

Hủy mọi thay đổi cần lấy đúng snapshot gốc cùng file+SHA, hiển thị ngày và tiền sau khôi phục trước khi xác nhận. Bản hiện tại được lưu thành archive, lần reset cũng là một bước có thể Undo/Redo. Nếu snapshot gốc không còn được đồng bộ thì chặn reset thay vì dùng nhầm save khác. Thay đổi từ trước bản này không có lịch sử từng bước; có thể dùng reset về gốc hoặc bản sao đã lưu.

Kiểm tra: unit lịch sử (tiền, chuyển nhượng, RNG, đội hình, undo reset, guard khác Career/dữ liệu lệch, bảo toàn metadata, giới hạn 25 bước), 12 kiểm tra live/quick/resume, regression v4 với save thực. UI trên localhost riêng: đổi Hakimi/Pacho, undo, redo, reload giữ đúng thay đổi, reset về gốc tạo archive, undo reset khôi phục lại đổi chỗ. More không còn các nút/ô bị loại. Không thao tác reset trên Career thực của người dùng. Không bật ghi vào FC27. Không chạy lại bộ 2.000 trận vì engine mô phỏng không thay đổi; không kiểm tra native gameplay trong FC27.
