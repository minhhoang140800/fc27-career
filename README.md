# FC 27 Career Overlay

Standalone transparent in-game data overlay for **EA SPORTS FC 27** (Electron + `eafc-db-kit`).

## Tính năng chính
- **Overlay trong suốt luôn nổi trên game** (`Alt + O` ẩn/hiện, `Alt + G` xuyên chuột, hoặc tay cầm XInput `View + Menu`).
- **Đội hình CLB, Tìm kiếm & Wonderkids, CLB & Giải đấu** với sort theo mọi cột và bộ lọc Cầu thủ tự do.
- **Bộ lọc giới tính** (Tất cả / Nam / Nữ) trên thanh tab, áp dụng cho cả 3 tab và được ghi nhớ.
- **Theo dõi cầu thủ cho mượn** (tab *Cho mượn*): đội bạn cho mượn đi / mượn về / toàn bộ; CLB chủ quản, CLB đang chơi, ngày hết hạn, điều khoản mua đứt, bàn/trận và mức tăng OVR kể từ lần đầu overlay ghi nhận (lịch sử lưu ở `%APPDATA%\fc-career-overlay\loan-history.json`).
- **Career Live Auto-Sync:** tự động đồng bộ trực tiếp từ Live Editor qua `lua/fc_overlay_sync.lua` (`C:\FC 27 Live Editor\lua\autorun\fc_overlay_sync.lua`).
- **Đọc trực tiếp `Squads*` và `.db`** trong thư mục `settings` của EA SPORTS FC 27.

## Cài đặt & Chạy trên máy mới
1. Cài **Node.js** (>= 20).
2. Mở terminal tại thư mục dự án và chạy:
   ```powershell
   npm install
   ```
3. Copy `lua/fc_overlay_sync.lua` vào `C:\FC 27 Live Editor\lua\autorun\` (nếu dùng Live Editor).
4. Chạy `Launch Overlay.bat` (hoặc `.\node_modules\.bin\electron.exe .`).
