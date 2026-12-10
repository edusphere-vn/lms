// Class photos (proof that the teacher and the student were in class), stored in Cloudflare R2.
//   POST /api/proof/upload  body = the image bytes (JPEG, PNG or WebP, at most 400 KB), header x-session-id
//   POST /api/proof/get     { sessionId }  -> the image bytes
// Allowed: admin, or the teacher of that class. The browser shrinks the picture to about 100 KB before upload.
// R2 bucket binding: PROOFS (see wrangler.toml). Old photos are removed by an R2 lifecycle rule on the "proof/" prefix.
import { HttpError, getDoc, patchDoc } from "./google.js";

export const MAX_BYTES = 400 * 1024;
const SESSION_ID = /^[A-Za-z0-9_.-]{3,128}$/;

export function imageType(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

async function ownSession(env, id, claims) {
  if (!SESSION_ID.test(id || "")) throw new HttpError(400, "Invalid class id");
  const s = await getDoc(env, `sessions/${id}`);
  if (claims.role === "teacher" && (!claims.teacherId || s.teacherId !== claims.teacherId)) throw new HttpError(403, "This is not your class");
  return s;
}
const bucket = (env) => { if (!env.PROOFS) throw new HttpError(503, "Photo storage is not set up yet"); return env.PROOFS; };

export async function uploadProof(env, request, claims) {
  const id = request.headers.get("x-session-id") || "";
  const s = await ownSession(env, id, claims);
  if (s.locked && claims.role !== "admin") throw new HttpError(403, "Payroll for this class is closed");
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new HttpError(400, "No picture received");
  if (bytes.byteLength > MAX_BYTES) throw new HttpError(413, "Picture is too large");
  const type = imageType(bytes);
  if (!type) throw new HttpError(415, "Only JPEG, PNG or WebP pictures");
  const r2 = bucket(env), at = Date.now(), key = `proof/${id}/${at}.${type.split("/")[1]}`;
  await r2.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { sessionId: id, by: claims.sub } });
  const proof = { key, at, by: claims.sub, byRole: claims.role, size: bytes.byteLength, type };
  await patchDoc(env, `sessions/${id}`, { proof });
  if (s.proof?.key && s.proof.key !== key) await r2.delete(s.proof.key).catch(() => {});
  return proof;
}

export async function getProof(env, request, claims) {
  const b = await request.json().catch(() => ({}));
  const s = await ownSession(env, String(b.sessionId || ""), claims);
  if (!s.proof?.key) throw new HttpError(404, "No photo for this class");
  const obj = await bucket(env).get(s.proof.key);
  if (!obj) throw new HttpError(404, "Photo was removed (older than the keep period)");
  return new Response(obj.body, { status: 200, headers: { "content-type": obj.httpMetadata?.contentType || s.proof.type || "image/jpeg", "cache-control": "private, max-age=3600" } });
}
