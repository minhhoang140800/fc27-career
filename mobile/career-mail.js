const POS=['GK','SW','RWB','RB','RCB','CB','LCB','LB','LWB','RDM','CDM','LDM','RM','RCM','CM','LCM','LM','RAM','CAM','LAM','RF','CF','LF','RW','RS','ST','LS','LW'];
const rawValue=p=>{const b=p?.raw?.match(/../g)?.map(h=>parseInt(h,16));return b?.length>=6?{type:b[5],value:b[1]+b[2]*256+b[3]*65536+b[4]*16777216}:null;};
export function localizeMail(mail,{locale='vi',playerName=id=>'#'+id,teamName=id=>'CLB '+id}={}){
 if(locale!=='vi')return mail;
 const key=mail.bodyKey||'',params=mail.params||[],player=playerName(params.find(p=>p.type==='player')?.id),team=teamName(params.find(p=>p.type==='team')?.id);
 const values=params.map(rawValue).filter(Boolean),money=n=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(n);
 const currencies=values.filter(p=>p.type===7).map(p=>p.value);let subject,body;
 if(/PlayerSold/i.test(key)){
  subject=`Đã bán ${player}`;
  body=`${player} đã đạt thỏa thuận với ${team}. Giá bán: ${currencies[0]!=null?money(currencies[0]):'chưa xác định'}.
Ban lãnh đạo sẽ cấp ${currencies[1]!=null?money(currencies[1]):'phần tiền được duyệt'} vào ngân sách chuyển nhượng khi nhận được tiền.${/PreContract/i.test(key)?' Thông báo trong game ghi thương vụ hoàn tất khi kỳ chuyển nhượng mở cửa.':''}`;
 }else if(/InjuryReturn/i.test(key)){
  subject=`${player} đã bình phục`;
  body=`Đội ngũ y tế xác nhận ${player} có thể trở lại tập cùng đội một. Hãy đánh giá thể lực trước khi đưa vào thi đấu; sử dụng quá sớm có thể khiến chấn thương tái phát hoặc làm chậm quá trình hồi phục.`;
 }else if(/TM_Injury/i.test(key)){
  subject=`${player} chấn thương`;const days=values.find(p=>p.type===0x1d)?.value;
  body=`${player} gặp chấn thương${days!=null?` và có thể nghỉ tới ${days} ngày`:''}. Đội ngũ y tế đang hỗ trợ quá trình hồi phục.`;
 }else if(/AssistantCaptainLeadership/i.test(key)){
  subject=`Đội trưởng trận gặp ${team}`;
  body=`Trợ lý đề xuất trao băng đội trưởng cho ${player} trong trận gặp ${team}, nhờ khả năng lãnh đạo và sự tôn trọng từ các đồng đội. Quyết định cuối cùng thuộc về bạn.`;
 }else if(/PositionChange_Completed/i.test(key)){
  const position=POS[values.find(p=>p.type===0x0d)?.value]||'vị trí mới';
  subject=`${player} sẵn sàng đổi vị trí`;body=`${player} đã đạt yêu cầu về kỹ thuật và thể lực để thử sức ở vị trí ${position}. Ban huấn luyện sẽ áp dụng phương án này khi bạn lựa chọn sử dụng cầu thủ ở vị trí đó.`;
 }else if(/DevelopmentPlan_Peak_Completed/i.test(key)){
  subject=`Tiến trình phát triển của ${player}`;body=`${player} đã đạt các mục tiêu phát triển kỹ thuật và thể lực đặt ra. Ban huấn luyện tiếp tục theo dõi; cầu thủ có thể còn khả năng vượt qua mức dự kiến trước đó.`;
 }else if(/Internationals_Job_Offer_Expired/i.test(key)){
  subject='Lời mời đội tuyển đã hết hạn';body='Lời mời dẫn dắt đội tuyển đã được rút lại do không nhận được phản hồi trong thời hạn.';
 }else if(/Internationals_Job_Offer_Expiry/i.test(key)){
  subject='Lời mời đội tuyển sắp hết hạn';body='Liên đoàn đang chờ phản hồi về lời mời dẫn dắt đội tuyển. Kiểm tra lời mời trong game nếu bạn muốn nhận công việc này.';
 }else if(/Internationals_Job_Offer/i.test(key)){
  subject='Lời mời dẫn dắt đội tuyển';body=`Liên đoàn muốn trao đổi về việc bạn dẫn dắt đội tuyển${/^IWL_/i.test(key)?' nữ':''}. Chi tiết đề nghị nằm trong thông báo gốc.`;
 }else if(/internationals_players_leaving/i.test(key)){
  subject='Cầu thủ được triệu tập lên tuyển';body='Một số cầu thủ sẽ vắng mặt trong thời gian làm nhiệm vụ đội tuyển quốc gia. Hãy điều chỉnh đội hình cho các trận đấu trong giai đoạn này.';
 }else if(/InternationalManagement_Rumors/i.test(key)){
  subject='Cơ hội dẫn dắt đội tuyển';body='Một số liên đoàn đang tìm huấn luyện viên trưởng và có thể gửi lời mời trong những tháng tới. Chưa có đề nghị chính thức được xác nhận.';
 }else if(/DeadlineDayEndedEmail/i.test(key)){
  subject='Kỳ chuyển nhượng đã đóng cửa';body='Thời hạn đăng ký chuyển nhượng đã kết thúc. Các thương vụ đang đàm phán không thể hoàn tất trong kỳ chuyển nhượng này.';
 }
 return subject?{...mail,subject,body,translated:true}:mail;
}
