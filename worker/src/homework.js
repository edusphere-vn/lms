// Homework routes (students hand in, the Worker marks the quiz items so answers never reach the browser).
//   POST /api/homework/submit  { sessionId, answers: { "0": "...", "2": 1 } }      student of that class
//   POST /api/homework/photo   image bytes, header x-session-id                    student of that class
//   POST /api/homework/photo-get { sessionId, sc }                               admin, the class's teacher, or that student
// Sheets: hw_subs/{sessionId}_{sc}. Photos: R2 bucket PROOFS, prefix "hw/" (lifecycle rule removes old ones).
import { HttpError, getDoc, patchDoc } from "./google.js";
import { imageType } from "./proof.js";

export const MAX_PHOTO = 400 * 1024, MAX_ANSWER = 4000;
const SESSION_ID = /^[A-Za-z0-9_.-]{3,128}$/;

// same text = same answer: no case, no extra spaces, no end punctuation, curly quotes made straight
export const normAnswer = (s) => String(s ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().replace(/[.!?;,]+$/, "").trim();

// Marks multiple choice and fill-in items. Returns { marks: { i: true|false }, right, total }.
export function grade(items, answers = {}) {
  const marks = {}; let right = 0, total = 0;
  (items || []).forEach((it, i) => {
    if (it.t !== "mcq" && it.t !== "gap") return;
    total++;
    const a = answers[String(i)];
    const ok = it.t === "mcq" ? a !== "" && a != null && Number(a) === Number(it.answer)
      : String(it.answer || "").split("|").map(normAnswer).filter(Boolean).includes(normAnswer(a));
    marks[String(i)] = ok; if (ok) right++;
  });
  return { marks, right, total };
}

// keep only answers to real questions, as short strings (multiple choice as the choice number)
export function cleanAnswers(items, answers = {}) {
  const out = {};
  (items || []).forEach((it, i) => {
    const a = answers?.[String(i)];
    if (a == null || a === "" || it.t === "link" || it.t === "photo") return;
    out[String(i)] = it.t === "mcq" ? Number(a) : String(a).slice(0, MAX_ANSWER);
  });
  return out;
}

async function studentSession(env, id, claims) {
  if (!SESSION_ID.test(id || "")) throw new HttpError(400, "Invalid class id");
  const s = await getDoc(env, `sessions/${id}`);
  if (claims.role !== "student" || !claims.sc || !(s.scs || []).includes(claims.sc)) throw new HttpError(403, "This is not your class");
  if (!s.hw?.id) throw new HttpError(404, "This class has no homework");
  return s;
}
const existing = (env, path) => getDoc(env, path).catch((e) => { if (e.status === 404) return null; throw e; });

export async function submitHomework(env, b, claims) {
  const s = await studentSession(env, String(b.sessionId || ""), claims), sc = claims.sc, path = `hw_subs/${s.id}_${sc}`;
  const prev = await existing(env, path);
  if (prev?.status === "returned") throw new HttpError(409, "Your teacher has already checked this homework");
  const set = await getDoc(env, `hw_sets/${s.hw.id}`);
  const answers = cleanAnswers(set.items, b.answers || {}), g = grade(set.items, answers);
  if ((set.items || []).some((it) => it.t === "photo") && !prev?.photo?.key) throw new HttpError(400, "Add a photo of your written work first");
  const sub = { sessionId: s.id, sc, teacherId: s.teacherId || "", hwId: s.hw.id, title: s.hw.title || set.title || "", due: s.hw.due || "",
    answers, marks: g.marks, auto: { right: g.right, total: g.total }, status: "submitted", submittedAt: Date.now() };
  await patchDoc(env, path, sub);
  return { ok: true, auto: sub.auto, marks: g.marks };
}

const bucket = (env) => { if (!env.PROOFS) throw new HttpError(503, "Photo storage is not set up yet"); return env.PROOFS; };

export async function uploadHomeworkPhoto(env, request, claims) {
  const s = await studentSession(env, request.headers.get("x-session-id") || "", claims), sc = claims.sc, path = `hw_subs/${s.id}_${sc}`;
  const prev = await existing(env, path);
  if (prev?.status === "returned") throw new HttpError(409, "Your teacher has already checked this homework");
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new HttpError(400, "No picture received");
  if (bytes.byteLength > MAX_PHOTO) throw new HttpError(413, "Picture is too large");
  const type = imageType(bytes);
  if (!type) throw new HttpError(415, "Only JPEG, PNG or WebP pictures");
  const r2 = bucket(env), at = Date.now(), key = `hw/${s.id}/${sc}/${at}.${type.split("/")[1]}`;
  await r2.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { sessionId: s.id, sc } });
  const photo = { key, at, size: bytes.byteLength, type };
  await patchDoc(env, path, { photo, sessionId: s.id, sc, teacherId: s.teacherId || "", hwId: s.hw.id, title: s.hw.title || "", due: s.hw.due || "", ...(prev?.status ? {} : { status: "draft" }) });
  if (prev?.photo?.key && prev.photo.key !== key) await r2.delete(prev.photo.key).catch(() => {});
  return photo;
}

export async function getHomeworkPhoto(env, request, claims) {
  const b = await request.json().catch(() => ({}));
  const id = String(b.sessionId || ""), sc = String(b.sc || claims.sc || "");
  if (!SESSION_ID.test(id) || !/^[A-Za-z0-9_.-]{1,64}$/.test(sc)) throw new HttpError(400, "Invalid request");
  const sub = await getDoc(env, `hw_subs/${id}_${sc}`);
  const allowed = claims.role === "admin" || (claims.role === "teacher" && claims.teacherId && sub.teacherId === claims.teacherId) || (claims.role === "student" && claims.sc === sc);
  if (!allowed) throw new HttpError(403, "Not allowed");
  if (!sub.photo?.key) throw new HttpError(404, "No photo");
  const obj = await bucket(env).get(sub.photo.key);
  if (!obj) throw new HttpError(404, "Photo was removed (older than the keep period)");
  return new Response(obj.body, { status: 200, headers: { "content-type": obj.httpMetadata?.contentType || "image/jpeg", "cache-control": "private, max-age=3600" } });
}
