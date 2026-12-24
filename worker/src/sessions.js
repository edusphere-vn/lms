// Việc trên buổi học mà admin hoặc giáo viên của buổi đó được gọi: tính lại số RC, AI viết nháp nhận xét.
import { HttpError, getDoc, patchDoc, queryArrayContains } from "./google.js";
import { recomputeRc } from "./rc-core.js";
import { buildDraftInput, textOf } from "./ai-draft-core.js";

// Đọc buổi học theo sessionId; giáo viên chỉ được đụng vào buổi của chính mình.
async function loadOwnSession(env, b, claims) {
  const id = String(b.sessionId || "");
  if (!/^[A-Za-z0-9_.-]{3,128}$/.test(id)) throw new HttpError(400, "sessionId không hợp lệ");
  const session = await getDoc(env, `sessions/${id}`);
  if (claims.role === "teacher" && (!claims.teacherId || session.teacherId !== claims.teacherId)) throw new HttpError(403, "Không phải buổi học của bạn");
  return session;
}

// Tính lại số RC của các học viên trong buổi sau khi giáo viên lưu điểm danh (giáo viên không đọc được buổi của giáo viên khác).
export async function recomputeRcRoute(env, b, claims) {
  const cur = await loadOwnSession(env, b, claims);
  const scs = (cur.scs || []).filter((x) => typeof x === "string"), all = new Map();
  for (const sc of scs) for (const d of await queryArrayContains(env, "sessions", "scs", sc)) all.set(d.id, d);
  const { updates } = recomputeRc([...all.values()], new Set(scs));
  for (const u of updates) await patchDoc(env, `sessions/${u.id}`, { rc: u.data.rc, rcNo: u.data.rcNo, rcSeq: u.data.rcSeq });
  // reportedAt changes on every edit; the first save by the teacher is what "report on time" is measured with
  if (claims.role === "teacher" && cur.reportedAt && !cur.firstReportAt) await patchDoc(env, `sessions/${cur.id}`, { firstReportAt: cur.reportedAt });
  const me = updates.find((u) => u.id === cur.id)?.data || { rc: cur.rc || {}, rcNo: cur.rcNo ?? null, rcSeq: cur.rcSeq ?? null };
  return { updated: updates.length, rc: me.rc, rcNo: me.rcNo, rcSeq: me.rcSeq };
}

// AI viết nháp nhận xét buổi học. Không ghi Firestore: giáo viên đọc, sửa rồi tự lưu.
// Cần secret ANTHROPIC_API_KEY (npx wrangler secret put ANTHROPIC_API_KEY). Model đặt trong biến DRAFT_MODEL.
export async function draftCommentRoute(env, b, claims) {
  if (!env.ANTHROPIC_API_KEY) throw new HttpError(503, "Chưa cấu hình khóa AI trên máy chủ");
  const session = await loadOwnSession(env, b, claims);
  const scs = session.scs || [];
  if (scs.length !== 1 || !scs[0]) throw new HttpError(400, "Chỉ viết nháp cho buổi một học viên");
  const student = await getDoc(env, `students/${scs[0]}`).catch(() => null);
  const input = buildDraftInput({ session, student, course: null, rc: null });
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.DRAFT_MODEL || "claude-sonnet-5-5", max_tokens: 400, system: input.system, messages: [{ role: "user", content: input.user }] }),
  });
  if (!resp.ok) throw new HttpError(502, "AI tạm thời không trả lời, thử lại sau");
  const draft = textOf(await resp.json());
  if (!draft) throw new HttpError(502, "AI không trả về nội dung");
  return { draft };
}
