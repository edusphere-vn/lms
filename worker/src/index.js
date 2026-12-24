// Cloudflare Worker: các việc đặc quyền của Edusphere LMS.
//   POST /api/users/create  { username, password, role, displayName?, teacherId?, sc?, agencyId? }
//   POST /api/users/reset   { uid, password }
//   POST /api/users/delete  { uid }   (xóa tài khoản đăng nhập và users/{uid}; không cho admin tự xóa mình)
//   POST /api/sessions/recompute-rc { sessionId }   (admin hoặc giáo viên của buổi đó: tính lại số RC của các học viên trong buổi)
//   POST /api/reports/draft-comment { sessionId }   (admin hoặc giáo viên của buổi đó: AI viết NHÁP nhận xét, không lưu)
//   POST /api/proof/upload (image bytes, header x-session-id) and /api/proof/get { sessionId }: class photos in R2 (proof.js)
//   POST /api/homework/submit, /api/homework/photo, /api/homework/photo-get: homework hand-in and marking (homework.js)
// Người gọi gửi ID token Firebase; route users/* chỉ admin (claim role=admin), route buổi học cho cả giáo viên.
// Biến môi trường: PROJECT_ID, ALLOWED_ORIGINS, DRAFT_MODEL (tùy chọn); secret FIREBASE_SERVICE_ACCOUNT (JSON), ANTHROPIC_API_KEY.
import { HttpError, verifyIdToken } from "./google.js";
import { createUser, resetPassword, deleteUser } from "./users.js";
import { recomputeRcRoute, draftCommentRoute } from "./sessions.js";
import { uploadProof, getProof } from "./proof.js";
import { submitHomework, uploadHomeworkPhoto, getHomeworkPhoto } from "./homework.js";

export { verifyIdToken };

// [handler, vai trò được gọi]
const ROUTES = {
  "/api/users/create": [createUser, ["admin"]],
  "/api/users/reset": [resetPassword, ["admin"]],
  "/api/users/delete": [deleteUser, ["admin"]],
  "/api/sessions/recompute-rc": [recomputeRcRoute, ["admin", "teacher"]],
  "/api/reports/draft-comment": [draftCommentRoute, ["admin", "teacher"]],
  "/api/proof/upload": [uploadProof, ["admin", "teacher"], true],
  "/api/proof/get": [getProof, ["admin", "teacher"], true],
  "/api/homework/submit": [submitHomework, ["student"]],
  "/api/homework/photo": [uploadHomeworkPhoto, ["student"], true],
  "/api/homework/photo-get": [getHomeworkPhoto, ["admin", "teacher", "student"], true],
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin)
      ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type, x-session-id", "access-control-allow-methods": "POST, OPTIONS", vary: "origin" }
      : {};
    const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", ...cors } });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const path = new URL(request.url).pathname, route = ROUTES[path];
      if (!route || request.method !== "POST") throw new HttpError(404, "Not found");
      if (!allowed.includes(origin)) throw new HttpError(403, "This website is not allowed to call the server");
      const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
      const claims = await verifyIdToken(token, env.PROJECT_ID);
      const [handler, roles, raw] = route;
      if (!roles.includes(claims.role)) throw new HttpError(403, "Only an admin can do this");
      // raw routes read the request themselves (image upload) and may answer with a Response (image download)
      const out = await handler(env, raw ? request : await request.json(), claims);
      if (out instanceof Response) { for (const [k, v] of Object.entries(cors)) out.headers.set(k, v); return out; }
      return json(200, out);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      return json(500, { error: "Server error" });
    }
  },
};
