// Gọi Google API từ Worker: xác minh ID token Firebase, lấy access token của service account, đọc/ghi Firestore REST.
export const AUTH_DOMAIN = "lms.edusphere.vn";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const enc = (s) => new TextEncoder().encode(s);
const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64uToJson = (s) => JSON.parse(new TextDecoder().decode(b64uToBytes(s)));
const bytesToB64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const strToB64u = (s) => bytesToB64u(enc(s));

// Lỗi có mã HTTP; thông báo được trả nguyên cho giao diện (tiếng Việt).
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---- Xác minh ID token của Firebase (RS256, khóa công khai của Google) ----
let jwksCache = { at: 0, keys: null };
async function getJwks() {
  if (jwksCache.keys && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new HttpError(502, "Could not load the sign-in keys");
  jwksCache = { at: Date.now(), keys: (await res.json()).keys };
  return jwksCache.keys;
}

export async function verifyIdToken(token, projectId) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) throw new HttpError(401, "Your sign-in is not valid. Sign in again");
  const header = b64uToJson(parts[0]), claims = b64uToJson(parts[1]);
  if (header.alg !== "RS256") throw new HttpError(401, "Your sign-in is not valid. Sign in again");
  const jwk = (await getJwks()).find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, "Your sign-in is not valid. Sign in again");
  const key = await crypto.subtle.importKey("jwk", jwk, RSA, false, ["verify"]);
  const ok = await crypto.subtle.verify(RSA.name, key, b64uToBytes(parts[2]), enc(`${parts[0]}.${parts[1]}`));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`
      || !claims.sub || claims.exp < now || claims.iat > now + 300) throw new HttpError(401, "Your session is not valid or has expired. Sign in again");
  return claims;
}

// ---- Access token của service account (OAuth2 JWT bearer) ----
let accessCache = { at: 0, token: null };
async function getAccessToken(env) {
  if (accessCache.token && Date.now() - accessCache.at < 3000_000) return accessCache.token;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const head = strToB64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = strToB64u(JSON.stringify({
    iss: sa.client_email, sub: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore",
  }));
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", b64uToBytes(pem.replace(/\+/g, "-").replace(/\//g, "_")), RSA, false, ["sign"]);
  const sig = await crypto.subtle.sign(RSA.name, key, enc(`${head}.${body}`));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${bytesToB64u(sig)}` }),
  });
  if (!res.ok) throw new HttpError(502, "The server could not get access to Google");
  accessCache = { at: Date.now(), token: (await res.json()).access_token };
  return accessCache.token;
}

// Gọi một Google API bằng quyền service account. Lỗi 400 và 404 (không có tài liệu) giữ nguyên mã, lỗi khác thành 502.
export async function google(env, url, method, payload) {
  const res = await fetch(url, {
    method, headers: { authorization: `Bearer ${await getAccessToken(env)}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 400 || res.status === 404 ? res.status : 502, data?.error?.message || "Google API error");
  return data;
}

// ---- Identity Toolkit (tài khoản Firebase Auth) ----
export const IDP = (env) => `https://identitytoolkit.googleapis.com/v1/projects/${env.PROJECT_ID}`;

// ---- Firestore REST ----
export const FS = (env) => `https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents`;
export const fromFs = (v) => !v ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue
  : "arrayValue" in v ? (v.arrayValue.values || []).map(fromFs) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)])) : null;
export const toFs = (v) => v == null ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(toFs) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
export const decodeDoc = (d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromFs(v)])) });

export const getDoc = async (env, path) => decodeDoc(await google(env, `${FS(env)}/${path}`, "GET"));
export const deleteDoc = (env, path) => google(env, `${FS(env)}/${path}`, "DELETE");
// Ghi đè đúng các trường được truyền (updateMask), các trường khác của tài liệu giữ nguyên.
export function patchDoc(env, path, fields) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
  return google(env, `${FS(env)}/${path}?${mask}`, "PATCH", { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toFs(v)])) });
}
// Mọi tài liệu của collection có trường mảng `field` chứa `value`.
export async function queryArrayContains(env, collectionId, field, value) {
  const rows = await google(env, `${FS(env)}:runQuery`, "POST", { structuredQuery: { from: [{ collectionId }], where: { fieldFilter: { field: { fieldPath: field }, op: "ARRAY_CONTAINS", value: toFs(value) } } } });
  return rows.filter((r) => r.document).map((r) => decodeDoc(r.document));
}
