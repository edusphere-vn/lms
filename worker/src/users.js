// Tài khoản đăng nhập (chỉ admin): tạo, đặt lại mật khẩu, xóa. Hồ sơ đi kèm nằm ở users/{uid}.
import { HttpError, google, IDP, AUTH_DOMAIN, getDoc, patchDoc, deleteDoc } from "./google.js";

export const ROLES = ["admin", "teacher", "student", "agency"];
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const CLAIM_KEYS = ["teacherId", "sc", "agencyId"];
const checkPassword = (pw) => { if (String(pw || "").length < 8) throw new HttpError(400, "The temporary password needs at least 8 characters"); };
// Hồ sơ users/{uid} chỉ chứa chữ và true/false.
const writeUserDoc = (env, uid, fields) => patchDoc(env, `users/${uid}`, Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "boolean" ? v : String(v)])));

export async function createUser(env, b) {
  const username = String(b.username || "").trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new HttpError(400, "Username: 3 to 32 characters, lowercase letters, numbers, . _ -");
  if (!ROLES.includes(b.role)) throw new HttpError(400, "Invalid role");
  checkPassword(b.password);
  const claims = { role: b.role };
  if (b.role === "teacher") { if (!b.teacherId) throw new HttpError(400, "Missing teacher id"); claims.teacherId = String(b.teacherId); }
  if (b.role === "student") { if (!b.sc) throw new HttpError(400, "Missing student code (SC)"); claims.sc = String(b.sc); }
  if (b.role === "agency")  { if (!b.agencyId) throw new HttpError(400, "Missing agency id"); claims.agencyId = String(b.agencyId); }
  const created = await google(env, `${IDP(env)}/accounts`, "POST", {
    email: `${username}@${AUTH_DOMAIN}`, password: b.password, displayName: b.displayName || username,
    emailVerified: true,
  });
  // accounts (sign-up) ignores customAttributes, so the role claims are set in a second call.
  // Without them the first login reached the portal with no claims ("missing claim") until an admin reset.
  await google(env, `${IDP(env)}/accounts:update`, "POST", { localId: created.localId, customAttributes: JSON.stringify(claims) });
  await writeUserDoc(env, created.localId, { username, displayName: b.displayName || username, mustChangePassword: true, ...claims });
  return { uid: created.localId, username };
}

export async function resetPassword(env, b) {
  if (!b.uid) throw new HttpError(400, "Missing account id");
  checkPassword(b.password);
  // Gán lại quyền (claims) từ hồ sơ users/{uid}, để tài khoản thiếu claim được sửa khi đặt lại mật khẩu.
  const prof = await getDoc(env, `users/${b.uid}`).catch(() => ({}));
  const update = { localId: b.uid, password: b.password };
  if (ROLES.includes(prof.role)) {
    const claims = { role: prof.role };
    for (const k of CLAIM_KEYS) if (typeof prof[k] === "string" && prof[k]) claims[k] = prof[k];
    update.customAttributes = JSON.stringify(claims);
  }
  await google(env, `${IDP(env)}/accounts:update`, "POST", update);
  await writeUserDoc(env, b.uid, { mustChangePassword: true });
  return { uid: b.uid };
}

export async function deleteUser(env, b, claims) {
  const uid = String(b.uid || "");
  if (!/^[A-Za-z0-9]{6,128}$/.test(uid)) throw new HttpError(400, "Invalid account id");
  if (uid === claims.sub) throw new HttpError(400, "You cannot delete your own account");
  try { await google(env, `${IDP(env)}/accounts:delete`, "POST", { localId: uid }); }
  catch (e) { if (!/USER_NOT_FOUND/.test(e.message)) throw e; }   // đã xóa rồi thì coi như xong
  await deleteDoc(env, `users/${uid}`);
  return { uid };
}
