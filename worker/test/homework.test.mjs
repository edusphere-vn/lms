// Homework routes with a fake R2 bucket and a fake Firestore: node --test worker/test/homework.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import worker from "../src/index.js";
import { grade, normAnswer, cleanAnswers } from "../src/homework.js";
import { toFs, fromFs } from "../src/google.js";

const b64u = (b) => Buffer.from(b).toString("base64url");
const tokenKeys = generateKeyPairSync("rsa", { modulusLength: 2048 }), saKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...tokenKeys.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }, PID = "esvn-lms";
function idToken(claims = {}) {
  const now = Math.floor(Date.now() / 1000), hd = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }));
  const p = b64u(JSON.stringify({ aud: PID, iss: `https://securetoken.google.com/${PID}`, sub: "uid-s", iat: now, exp: now + 3600, role: "student", sc: "ES1", ...claims }));
  return `${hd}.${p}.${b64u(createSign("RSA-SHA256").update(`${hd}.${p}`).sign(tokenKeys.privateKey))}`;
}
const objects = new Map();
const PROOFS = { put: async (k, body, o) => { objects.set(k, { body: new Uint8Array(body), httpMetadata: o.httpMetadata }); }, get: async (k) => objects.get(k) || null, delete: async (k) => { objects.delete(k); } };
const env = { PROJECT_ID: PID, ALLOWED_ORIGINS: "https://lms.edusphere.vn", PROOFS,
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "sa@x", private_key: saKeys.privateKey.export({ type: "pkcs8", format: "pem" }) }) };
const ITEMS = [{ t: "mcq", q: "Pick B", options: ["A", "B"], answer: 1 }, { t: "gap", q: "I ___ a student", answer: "am|'m" }, { t: "text", q: "Write 3 lines" }, { t: "link", q: "Watch", url: "https://x" }];
const db = {
  "sessions/SE1": { teacherId: "T1", scs: ["ES1", "ES2"], hw: { id: "H1", title: "Unit 1", due: "2026-12-20" } },
  "sessions/SE2": { teacherId: "T1", scs: ["ES1"] },
  "sessions/SE3": { teacherId: "T1", scs: ["ES1"], hw: { id: "H2", title: "Writing" } },
  "hw_sets/H1": { title: "Unit 1", items: ITEMS },
  "hw_sets/H2": { title: "Writing", items: [{ t: "photo", q: "Write a letter" }] },
};
globalThis.fetch = async (url, init = {}) => {
  url = String(url); const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (url.includes("securetoken@system")) return ok({ keys: [jwk] });
  if (url === "https://oauth2.googleapis.com/token") return ok({ access_token: "t" });
  const m = url.match(/\/documents\/([^?]+)(\?.*)?$/); if (!m) return new Response("{}", { status: 404 });
  const path = decodeURIComponent(m[1]);
  if (init.method === "GET") { const d = db[path]; if (!d) return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404 });
    return ok({ name: `x/${path}`, fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, toFs(v)])) }); }
  if (init.method === "PATCH") { const f = JSON.parse(init.body).fields; db[path] = { ...(db[path] || {}), ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, fromFs(v)])) }; return ok({}); }
  return new Response("{}", { status: 404 });
};
const post = (path, body, claims) => worker.fetch(new Request("https://api.x" + path, { method: "POST", headers: { authorization: `Bearer ${idToken(claims)}`, origin: "https://lms.edusphere.vn", "content-type": "application/json" }, body: JSON.stringify(body) }), env);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const photo = (id, claims = {}) => worker.fetch(new Request("https://api.x/api/homework/photo", { method: "POST", headers: { authorization: `Bearer ${idToken(claims)}`, origin: "https://lms.edusphere.vn", "x-session-id": id }, body: JPEG }), env);

test("marking: multiple choice by number, fill-in ignores case, spaces, end dot, and allows several right answers", () => {
  assert.equal(normAnswer("  I  AM. "), "i am");
  const g = grade(ITEMS, { 0: 1, 1: " AM." });
  assert.deepEqual(g, { marks: { 0: true, 1: true }, right: 2, total: 2 });
  assert.deepEqual(grade(ITEMS, { 0: "0", 1: "is" }).right, 0);
  assert.equal(grade(ITEMS, { 1: "’m" }).marks[1], true);
  assert.deepEqual(cleanAnswers(ITEMS, { 0: "1", 2: "x".repeat(5000), 3: "skip", 9: "no" }), { 0: 1, 2: "x".repeat(4000) });
});
test("student hands in: the Worker marks it and stores a small sheet; answers never go back", async () => {
  const r = await post("/api/homework/submit", { sessionId: "SE1", answers: { 0: 1, 1: "is", 2: "My essay" } }); assert.equal(r.status, 200);
  const out = await r.json(); assert.deepEqual(out.auto, { right: 1, total: 2 }); assert.equal(JSON.stringify(out).includes("am|"), false);
  const sub = db["hw_subs/SE1_ES1"]; assert.equal(sub.status, "submitted"); assert.equal(sub.teacherId, "T1"); assert.equal(sub.answers[2], "My essay"); assert.equal(sub.marks[1], false);
});
test("not allowed: other student's class, class without homework, teacher, after the teacher checked it", async () => {
  assert.equal((await post("/api/homework/submit", { sessionId: "SE1", answers: {} }, { sc: "ES9" })).status, 403);
  assert.equal((await post("/api/homework/submit", { sessionId: "SE2", answers: {} })).status, 404);
  assert.equal((await post("/api/homework/submit", { sessionId: "SE1", answers: {} }, { role: "teacher", teacherId: "T1" })).status, 403);
  db["hw_subs/SE1_ES2"] = { status: "returned", teacherId: "T1" };
  assert.equal((await post("/api/homework/submit", { sessionId: "SE1", answers: {} }, { sc: "ES2" })).status, 409);
});
test("photo homework: needs the photo first; the photo is stored under hw/ and the teacher can open it", async () => {
  assert.equal((await post("/api/homework/submit", { sessionId: "SE3", answers: {} })).status, 400);
  const r = await photo("SE3"); assert.equal(r.status, 200); const p = await r.json(); assert.match(p.key, /^hw\/SE3\/ES1\/\d+\.jpeg$/);
  assert.equal(db["hw_subs/SE3_ES1"].status, "draft");
  assert.equal((await post("/api/homework/submit", { sessionId: "SE3", answers: {} })).status, 200);
  const g = await post("/api/homework/photo-get", { sessionId: "SE3", sc: "ES1" }, { role: "teacher", teacherId: "T1" }); assert.equal(g.status, 200);
  assert.equal((await post("/api/homework/photo-get", { sessionId: "SE3", sc: "ES1" }, { role: "teacher", teacherId: "T2" })).status, 403);
  assert.equal((await post("/api/homework/photo-get", { sessionId: "SE3", sc: "ES1" }, { sc: "ES2" })).status, 403);
  await new Promise((res) => setTimeout(res, 5)); assert.equal((await photo("SE3")).status, 200);
  assert.equal([...objects.keys()].filter((k) => k.startsWith("hw/SE3/ES1/")).length, 1, "a new photo replaces the old one");
});
