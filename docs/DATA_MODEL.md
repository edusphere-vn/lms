# Mô hình dữ liệu (Firestore)

Nguồn: blueprint Edusphere Lite LMS, các quyết định của Peter ngày 26/11/2026.

| Collection | Khóa | Nội dung chính |
| --- | --- | --- |
| `config` | tên cài đặt | `sessions_per_rc`=10, `counts_toward_rc`=[Present, Absent], đơn giá lương (`rate_25`=100, `rate_50`=200, `rate_100`=400, `rate_absent_25/50/100`=25/50/100, `rate_demo`=0), lệch giờ Phil +1 |
| `users` | uid Auth | `username`, `displayName`, `role`, `teacherId`/`sc`/`agencyId`, `mustChangePassword` |
| `agencies` | agencyId | tên, liên hệ |
| `courses` | courseId | ESL_SP, IELTS_SP, ...; thang điểm `CEFR100` hoặc `IELTS_BAND`; tiêu chí chấm |
| `teachers` | teacherId | tên, ca làm việc (sáng/chiều/tối), đơn giá, trạng thái |
| `students` | SC (ES112) | họ tên, agencyId, `meetLink`, `stage` (`demo` = học thử, `enrolled` = chính thức; thiếu = enrolled), `minutes` (25/50/100), `enrolledAt`, `teacherIds` (để giới hạn quyền xem); `classMaterials` = tài liệu lớp [{title, url, materialId?, teacherId? (trống = mọi giáo viên), by, at}], tối đa 20, admin và giáo viên của học viên sửa được; lớp demo: `demoStatus` (trống = chưa xếp, `scheduled`, `rescheduled`, `cancelled`), `demoAt` (ngày giờ buổi demo gần nhất), `demoSessionId`, `demoCancelReason` |
| `schedule` | teacherId | lịch tuần lặp lại của giáo viên: `cells` = {"<cột 0-6>_<HHMM>": {t: tên học viên (nhiều tên cách nhau dấu phẩy), k: na\|res}}, khung 30 phút giờ VN 06:00-23:30 (chỉ admin ghi, giáo viên xem lịch của mình) |
| `enrollments` | `<SC>_<ngày bắt đầu>` | sc, courseId, teacherId, số tuần, số buổi, 25/50 phút, ngày bắt đầu/kết thúc, New/Extend, `status` = `OnGoing` (Đang diễn ra) / `Hold` (Tạm dừng) / `End` (Dừng) / `Cancelled` (Hủy); dữ liệu cũ Processing/Active/trống = OnGoing, Done = End (package-core.js). Hold: hạn quay lại = buổi cuối + 14 tuần |
| `billing` | cùng id với enrollment | hóa đơn, đã thu (chỉ admin, bổ sung sau) |
| `sessions` | id | ngày, giờ VN, độ dài, teacherId, `scs[]`, `agencyIds[]`, `attendance{sc: Present/Absent/Cancelled/Makeup}`, rcNo/rcSeq theo từng học viên, topic, lesson, vocabulary, homework, feedback, `makeupOf`, `kind` (`demo` = buổi học thử), `source` (`schedule` = đồng bộ từ lưới, `demo`, `import`, `moved` = admin chuyển ngày giờ hoặc giáo viên, đồng bộ lưới không ghi lại...), `movedFrom` = ngày giờ và giáo viên trước khi chuyển, `rescheduledTo`/`rescheduledFrom`, `cancelReason`, `firstReportAt` = lần đầu giáo viên lưu báo cáo (Worker ghi, dùng tính báo cáo đúng hạn), `locked`, `materials` = bản sao link tài liệu lớp [{title, url}] lấy lúc lưu báo cáo lần đầu, `hw` = bài tập về nhà của buổi {id (hw_sets), title, due, at, n, photo} |
| `hw_sets` | tự sinh | bộ bài tập về nhà CÓ đáp án: `title`, `courseId`, `level`, `note`, `items` [{t: text/mcq/gap/link/photo, q, options, answer (mcq: số thứ tự; gap: các đáp án đúng cách nhau dấu \|), url}], `teacherId` (người soạn, trống = trung tâm). Giáo viên và admin đọc |
| `hw_public` | cùng id | bản KHÔNG đáp án của `hw_sets` cho học viên đọc |
| `hw_subs` | `<sessionId>_<SC>` | bài nộp: `answers`, `marks` (đúng/sai từng câu tự chấm), `auto` {right,total}, `photo` {key,size} (ảnh trong R2, prefix `hw/`), `status` draft/submitted/returned, `score`, `comment`. Worker ghi khi học viên nộp (để chấm, học viên không thấy đáp án); giáo viên của buổi chấm và trả bài |
| `evaluations` | SC + số RC | Entrance hoặc Exam n (= cuối RC n), điểm từng tiêu chí, tổng, CEFR/Band, nhận xét, `status` Draft/Submitted/Approved |
| `public_reports` | mã bí mật dài | bản report hiện tại của 1 học viên (1 học viên 1 doc, ghi đè) |
| `rubrics` | thang + mức | bảng quy đổi điểm → CEFR/Band |
| `payroll_runs` | tháng + teacherId | số buổi theo trạng thái, số ca 25 phút, thành tiền (chỉ Worker ghi) |
| `audit_log` | tự tăng | ai, lúc nào, sửa gì |
| `config/holidays` | | ngày nghỉ của trung tâm: `list` = [{from, to, name, noticeId?}]. Lưới lịch không tạo buổi trong các ngày này |
| `leave_requests` | tự sinh | xin nghỉ. Giáo viên: `teacherId`, `from`, `to`. Học viên: `sc`, `sessionId`, `from` = `to` = ngày học, `time`. Chung: `reason`, `status` pending/approved/declined, `reply`, `createdAt`, `decidedAt` |
| `pay_questions` | `<teacherId>_<mã buổi hoặc YYYY-MM>` | giáo viên hỏi về lương: `ref`, `ym`, `text`, `status` open/answered, `reply` |
| `config/session_sync` | | lần đồng bộ hằng ngày gần nhất: `lastDay`, số buổi tạo/sửa/xóa |

## Quy tắc nghiệp vụ

- Mỗi RC đúng 10 buổi; chỉ Present và Absent được tính. Cancelled luôn có buổi bù (hoặc reschedule), hiện trong Attendance, không hiện trong Daily Report.
- Số RC của một buổi = ((thứ tự buổi tính của học viên − 1) div 10) + 1, đếm xuyên qua các gói Extend và các giáo viên.
- Lương: theo buổi (lớp nhóm cũng theo buổi). Vắng: 25 cho lớp 25 phút, 50 cho lớp 50 phút, 100 cho lớp 100 phút; một học viên vắng trong lớp nhóm vẫn trả đủ. Cancelled = 0. Buổi 100 phút mặc định gấp đôi buổi 50 phút (`rate_100`, chỉnh ở trang Hệ thống).
- Học viên mới: tạo ở giai đoạn Demo, admin "Tạo lớp demo" (session `kind = "demo"`), khi học viên chốt đăng ký thì "Chốt đăng ký" chuyển sang Enrolled và tạo gói học đầu tiên (`enrollments`). Buổi demo không tính RC, không vào báo cáo học viên, không cần học bù.
- Phí giáo viên cho buổi demo (Có mặt hoặc Vắng) là một mức chung `config/rate_demo` (mặc định 0, không phụ thuộc đơn giá riêng của giáo viên). Thêm bonus sau này chỉ cần sửa số này một lần.
- Demo: "Đổi lịch demo" tạo buổi demo mới, buổi cũ (chưa học) chuyển Cancelled kèm `rescheduledTo`. "Hủy demo" (học thử không chốt đăng ký) chuyển các buổi demo sắp tới sang Cancelled, học viên `status = Inactive`, `demoStatus = cancelled`; tên còn trên lưới cũng không sinh buổi nữa. "Mở lại: tạo lớp demo" để xếp lại.
- Đồng bộ lưới lịch → buổi học (session-sync.js) chỉ ghi phần thay đổi trong 14 ngày tới: tạo buổi mới, sửa buổi đổi giờ/giáo viên, xóa buổi không còn trên lưới. Buổi đã qua, đã điểm danh/báo cáo/chốt lương, hoặc không do lưới tạo (demo, học bù, nhập báo cáo cũ) không bao giờ bị ghi lại. Chạy tự động cho một giáo viên 3 giây sau khi lưới của người đó được lưu, và một lần mỗi ngày khi admin mở trang (nối thêm ngày mới). Cần chỉ mục `sessions (teacherId, date)` trong `firestore.indexes.json`.
- Tài liệu lớp: buổi chưa báo cáo hiện danh sách hiện tại của học viên (`students.classMaterials`); lần lưu báo cáo đầu tiên chép danh sách vào `sessions.materials`, nên đổi tài liệu sau đó chỉ áp dụng cho các buổi tiếp theo, buổi cũ giữ link cũ. Buổi đã báo cáo trước khi có tính năng này không hiện link.
- Số buổi còn lại của gói = số buổi của gói đang dùng − số buổi Present/Absent từ ngày bắt đầu gói (`packageUse` trong package-core.js). Còn 5 buổi trở xuống thì hiện ở Overview.
- Ngày nghỉ: buổi do lưới tạo trong ngày nghỉ bị xóa; học bù, demo, buổi đã chuyển giữ nguyên để admin tự xử lý. Bỏ ngày nghỉ thì buổi trong 14 ngày tới được tạo lại.
- Duyệt nghỉ của học viên: chỗ của học viên trong buổi thành Cancelled (cần học bù). Duyệt nghỉ của giáo viên: admin tìm người dạy thay hoặc hủy từng buổi.
- Học viên cần chú ý (watch-core.js): vắng từ 3 trong 10 buổi gần nhất, điểm bài mới nhất giảm từ 5 điểm (IELTS 0.5 band) trong 60 ngày, hoặc từ 2 homework quá hạn trong 30 ngày.
- Báo cáo đúng hạn: lưu lần đầu trong 24 giờ sau khi buổi học kết thúc (quality-core.js).
- Giờ lưu theo giờ VN; giờ Phil = VN + 1 (tự tính, không nhập tay).
- Tháng đã chốt lương: `sessions.locked = true`, luật Firestore chặn sửa.

## Nhập dữ liệu (SL-Going)

- Mã SC là mã học viên: các gói Extend dùng lại cùng SC nên một học viên có nhiều `enrollments` (id = `<SC>_<ngày bắt đầu>`). Cột Paid/Invoice vào `billing` (giáo viên đọc được enrollments nên không để thông tin thu tiền ở đó).
- Dòng "cần kiểm" (Cancelled mà Paid, ngày kết thúc sớm hơn bắt đầu, khóa lạ, SC dùng cho học viên khác...) vẫn được nhập, mã cảnh báo lưu ở `enrollments.flags`.
- Nhập lại cùng file là an toàn: ghi theo id cố định với `merge`.
