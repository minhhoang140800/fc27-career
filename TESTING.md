# Chuyển dự án sang máy / thư mục khác và test

Bộ export đã gồm mọi thứ cần để chạy test và xem thử giao diện **không cần game, không cần GitHub**.

## 1. Cần cài
- **Node.js 22+** (đang dùng 26.13.1). Kiểm tra: `node -v`.
- Mạng một lần để `npm install` tải `eafc-db-kit` (1.1.0, npm công khai) và Electron (chỉ cần nếu chạy app PC).

## 2. Cài và test (khoảng 1 phút)
```
npm install --omit=dev      # chỉ thư viện đọc save (đủ cho test + xem thử)
npm test                    # toàn bộ test
npm run preview             # xem thử web điện thoại: http://localhost:8790/career.html
```
`npm test` chạy:
| Test | Kiểm tra gì | Dữ liệu |
| :--- | :--- | :--- |
| `mobile/career-engine.test.mjs` | Engine chơi Career trên điện thoại: qua ngày, trận trực tiếp, thay người, 2000 trận mô phỏng (tỉ lệ bàn thắng), chuyển nhượng, journal | `test-data/career-state.json` |
| `src/career-message-text.test.mjs` | Đổi mã trong email / MXH / chat → tên đội, cầu thủ, giải, emoji | tự tạo |
| `tools/selftest.mjs` | Toàn bộ đường ống trên **save thật**: giải nén save → ngày, BXH (5743 dòng), lịch (5698), đội hình 4-2-1-3, chỉ số mùa giải (Mbappé 11 trận 10 bàn 3 kiến tạo), hộp thư không còn mã thô → `career-state.json` → engine đá 1 trận | `test-data/CmMgrC20261214005700013`, `test-data/overlay_live.tsv` |
| `src/career-stats|date|condition|messages.test.mjs` | So từng byte với Live Editor trên các save thử A/B/C/D14/T | cần `test-data/fixtures/payload_*.bin` — **không có trong bộ này**, test tự ghi `SKIP` |

Chạy selftest với save khác: `node tools/selftest.mjs <đường-dẫn-save> [overlay_live.tsv]` (chỉ kiểm tra cấu trúc, không so số liệu cố định).

## 3. Xem thử web điện thoại
`npm run preview` phục vụ `mobile/` và trả `test-data/*` cho đường dẫn `/data/*`:
- `http://localhost:8790/` — trang chính (đọc `test-data/career-data.json`)
- `http://localhost:8790/career.html` — Chơi Career (đọc `test-data/career-state.json`)

Mở bằng Chrome, bật DevTools → chế độ điện thoại (390×844). Tiến trình chơi lưu trong IndexedDB của trình duyệt (xoá: DevTools → Application → Clear storage). Ngôn ngữ đổi ở tab **Sync → Language**.

## 4. Dữ liệu mẫu (`test-data/`)
| File | Là gì |
| :--- | :--- |
| `CmMgrC20261214005700013` | Save Career FC 27 thật (Real Madrid, 21/11/2028, save "Minh Hoang Daniel"), 15,8 MB |
| `overlay_live.tsv` | Ảnh chụp dữ liệu Live Editor (tên giải đấu, lịch, BXH) |
| `career-state.json` | Dữ liệu PC gửi cho Chơi Career (tạo lại: `node tools/selftest.mjs` hoặc `exportCareerState()` trong `src/career-export.mjs`) |
| `career-data.json` | Dữ liệu trang chính (bản trên GitHub Pages lúc export) |
| `career-saves.json` | Danh sách save hiện ở tab Đồng bộ |
| `overlay-config.example.json` | Mẫu cấu hình app PC (**không có token**) |

## 5. Chạy app PC ở chỗ mới
1. `npm install` (đủ cả Electron) rồi `npm start`.
2. Cấu hình nằm ở `%APPDATA%\Career Deck\overlay-config.json`. Có thể chép từ `test-data/overlay-config.example.json`:
   - sửa `settingsDir` thành thư mục save FC 27;
   - điền `githubToken` mới (token cũ không đi kèm bộ này);
   - để `autoSyncGithub: false` nếu không muốn đẩy lên repo thật.
3. Muốn web điện thoại lên GitHub Pages riêng: đổi `githubRepo`, bật Pages cho repo đó, rồi chạy `node deploy-web.cjs` (đọc token từ cấu hình PC ở trên).
4. Lua cho Live Editor: chép `lua/fc_overlay_sync.lua` vào `C:\FC 27 Live Editor\lua\autorun`.

## 6. Lưu ý
- Save trong `test-data/` là dữ liệu chơi của bạn. Không đẩy thư mục này lên repo công khai.
- Ghi tiến trình từ điện thoại về save đang tắt (`WRITEBACK_ON=false` trong `mobile/career-ui.js`, `CAREER_WRITEBACK_ENABLED` ở PC).
- Kiến trúc, dữ kiện về định dạng save và việc còn dở: xem `handoff.md` và `docs/save-format-fc27.md`.

## Bản 3.9.0

- tools/skills-export.test.mjs: 22.371 cầu thủ × 34 trường so với raw save, di trú kỹ năng giữ tiến trình.
- mobile/career-skills.test.mjs: đối chứng hành vi theo kỹ năng, vai trò, build-up, thể lực và checkpoint.
- tools/budget-capture.test.mjs: đối chiếu cặp save mới, scouting 360k và ứng viên số dư; chỉ đọc.
- Chi tiết: docs/release-3.9.0.md.

