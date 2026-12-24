# Edusphere LMS

LMS gọn cho trung tâm tiếng Anh (20 giáo viên, 200 học viên, ~3.000 buổi/tháng), ưu tiên công nghệ miễn phí:
Firebase (Auth + Firestore, gói Spark), Cloudflare Pages/Worker, GitHub. Tên miền: `lms.edusphere.vn`.

## Cấu trúc

- `public/` giao diện web tĩnh, không cần build. `index.html` đăng nhập, `admin.html` trang admin, `app.html` cổng giáo viên / học viên / agency.
- `public/assets/` mã giao diện (ES module):
  - `firebase.js` kết nối Firebase và là nơi duy nhất nạp Firebase SDK (đổi phiên bản SDK chỉ sửa ở đây).
  - `data.js` hàm đọc dữ liệu và gọi Worker dùng chung (`docs`, `rowsOf`, `soft`, `writeInBatches`, `latestEnrollment`, `requireClaim`, `loadConfig`, `callApi`, ảnh).
  - `dom.js` dựng DOM và định dạng ngày, tiền; `appshell.js` khung thanh bên và thanh trên của mọi vai trò; `account.js` đổi mật khẩu.
  - `icons.js` bộ icon SVG duy nhất (không dùng emoji hay ký tự làm icon).
  - `time-core.js` giờ Việt Nam: mọi "hôm nay" và "lớp đã bắt đầu chưa" đều tính theo đây, không theo múi giờ của máy.
  - `*-core.js` và `sessions-filter.js` logic thuần (không DOM, không Firebase), kiểm thử bằng `npm run test:core`.
  - `admin.js` (khung admin), `admin-entities.js` (trang danh mục, tài khoản), `admin-system.js` (nhập dữ liệu, sao lưu, kiểm tra Firebase đang chạy đúng luật), `rc-admin.js` (học bù, chuyển lớp, chặn trùng giờ) và các trang `*-admin.js`; `approvals.js` là hàng chờ duyệt bài test dùng ở hai trang.
  - `dossier.js` báo cáo học viên dùng chung cho mọi vai trò; `eval-form.js` form chấm bài test cuối chu kỳ.
  - `app.js` chọn cổng theo vai trò; `teacher.js`, `student.js`, `agency.js` là ba cổng. Mỗi trang của giáo viên là một tệp `teacher-*.js`, dùng chung dữ liệu `t` do `teacher.js` tải.
  - `holidays.js` ngày nghỉ, `free-times.js` giờ trống khi xếp học bù, `leave.js` và `leave-admin.js` xin nghỉ, `pay-questions.js` hỏi về lương, `low-packages.js` gói sắp hết, `watch-view.js` học viên cần chú ý, `quality.js` chất lượng giáo viên, `report-print.js` báo cáo PDF.
  - `day-board.js` bảng lớp trong ngày ở Overview (logic ở `day-core.js`), `class-panel.js` khung xem một buổi học bên phải danh sách, `photo-wall.js` xem ảnh lớp dạng lưới. Icon và `manifest.json` để thêm LMS vào màn hình điện thoại.
- `firestore.rules` luật bảo mật theo vai trò (admin, teacher, student, agency).
- `worker/` Cloudflare Worker: `index.js` (định tuyến, quyền theo vai trò), `google.js` (xác thực, Firestore REST), `users.js` (tài khoản), `sessions.js` (tính lại RC, AI viết nháp nhận xét). `rc-core.js` là bản sao của `public/assets/rc-core.js`, kiểm thử bắt buộc hai file giống nhau.
- `scripts/` tạo admin đầu tiên và Apps Script xuất báo cáo cũ, sao lưu.
- `tests/` kiểm thử lõi, luật Firestore và trình duyệt (e2e).
- `docs/DATA_MODEL.md` mô hình dữ liệu và quy tắc nghiệp vụ.

## Thiết lập lần đầu

1. Firebase console: bật Authentication > Email/Password; Firestore đã tạo ở asia-southeast1, production mode.
2. Đăng nhập Firebase CLI và đẩy luật: `npx firebase login` rồi `npx firebase deploy --only firestore:rules,firestore:indexes` (luật + chỉ mục cho đồng bộ lịch).
3. Tạo admin đầu tiên bằng `scripts/bootstrap-admin.mjs` (xem hướng dẫn trong file). Không bao giờ commit file khóa service account.
4. Cloudflare Pages: kết nối repo này, build command để trống, output directory `public`. Sau đó gắn tên miền `lms.edusphere.vn`.

## Đăng nhập

Người dùng đăng nhập bằng tên đăng nhập + mật khẩu do admin cấp; Firebase Auth lưu dưới dạng `<tên>@lms.edusphere.vn` (email nội bộ, không gửi thư). Lần đầu bắt buộc đổi mật khẩu. Vai trò nằm trong custom claims do admin/Worker gán, người dùng không tự sửa được.

## Lộ trình

Giai đoạn 0 (đang làm): khung repo, luật bảo mật, đăng nhập, nhập dữ liệu 2026. Xem blueprint để biết các giai đoạn sau.

## Triển khai Worker

1. Firebase console > Project settings > Service accounts > Generate new private key (file JSON, chỉ để trên máy, không commit).
2. `cd worker && npx wrangler login`, rồi `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT` và dán toàn bộ nội dung file JSON.
3. Sửa `ALLOWED_ORIGINS` trong `worker/wrangler.toml` thành domain thật của giao diện (lms.edusphere.vn và địa chỉ `*.pages.dev`), rồi `npx wrangler deploy`.
4. Worker xác minh ID token Firebase của người gọi (claim `role = admin`), tạo user với custom claims (role, teacherId/sc/agencyId), ghi `users/{uid}` và đặt `mustChangePassword`.

## Kiểm thử

- `npm run test:core`: logic thuần (lưới lịch, nhập dữ liệu, RC, lương, học phí, báo cáo), không cần trình duyệt.
- `npm run test:rules`: luật Firestore trên emulator.
- `npm run test:worker`: Worker (tài khoản, tính lại RC, AI viết nháp).
- `npm run test:e2e`: trình duyệt thật trên emulator (đặt `CHROMIUM_PATH` nếu Playwright không tìm thấy trình duyệt).

File Excel thật của trung tâm không được đưa vào repo (repo công khai); các test dùng dữ liệu giả lập.
