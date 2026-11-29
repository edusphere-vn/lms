// Kiem thu route AI viet nhap nhan xet (fetch gia lap). Chay: node --test worker/test/draft.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import worker from "../src/index.js";
import { buildDraftInput, textOf } from "../src/ai-draft-core.js";

const b64u = (b) => Buffer.from(b).toString("base64url");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const PID = "esvn-lms";
function idToken(claims) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }));
  const p = b64u(JSON.stringify({ aud: PID, iss: `https://securetoken.google.com/${PID}`, sub: "u1", iat: now, exp: now + 3600, ...claims }));
  return `${h}.${p}.${b64u(createSign("RSA-SHA256").update(`${h}.${p}`).sign(keys.privateKey))}`;
}
const saKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = { PROJECT_ID: PID, ALLOWED_ORIGINS: "https://lms.edusphere.vn", ANTHROPIC_API_KEY: "test-key",
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: saKeys.privateKey.export({ type: "pkcs8", format: "pem" }) }) };
const val = (v) => typeof v === "string" ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : v && typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } } : { integerValue: String(v) };
const doc = (o) => ({ name: "projects/x/databases/(default)/documents/c/" + (o.id || "d"), fields: Object.fromEntries(Object.entries(o).filter(([k]) => k !== "id").map(([k, v]) => [k, val(v)])) });

const SESSION = { teacherId: "T2", scs: ["ES112"], date: "2026-11-23", time: "08:00", minutes: 50, attendance: { ES112: "Present" }, topic: "OXFORD 1", lesson: "Unit 1", feedback: "Tot" };
let anthropicCalls = [];
let anthropicOk = true;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (url.includes("securetoken@system")) return ok({ keys: [jwk] });
  if (url === "https://oauth2.googleapis.com/token") return ok({ access_token: "ya29.fake" });
  if (url === "https://api.anthropic.com/v1/messages") { anthropicCalls.push(JSON.parse(init.body)); return anthropicOk ? ok({ content: [{ type: "text", text: "Tiến bộ rõ rệt ở Unit 1." }] }) : new Response("{}", { status: 500 }); }
  if (url.includes("/documents/sessions/SES1")) return ok(doc({ id: "SES1", ...SESSION }));
  if (url.includes("/documents/sessions/SES2")) return ok(doc({ id: "SES2", ...SESSION, teacherId: "T9" }));
  if (url.includes("/documents/students/ES112")) return ok(doc({ id: "ES112", fullName: "Pham Thanh Thuy B", targetScore: "IELTS 6.5" }));
  return new Response("{}", { status: 404 });
};
const call = (body, claims = { role: "teacher", teacherId: "T2" }) => worker.fetch(new Request("https://api.x/api/reports/draft-comment", { method: "POST", headers: { authorization: `Bearer ${idToken(claims)}`, origin: "https://lms.edusphere.vn", "content-type": "application/json" }, body: JSON.stringify(body) }), env);

test("giao vien xin nhap cho buoi cua minh: tra ve nhap, khong ghi Firestore", async () => {
  anthropicCalls = [];
  const r = await call({ sessionId: "SES1" });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).draft, "Tiến bộ rõ rệt ở Unit 1.");
  assert.equal(anthropicCalls.length, 1);
  assert.match(anthropicCalls[0].messages[0].content, /Pham Thanh Thuy B/);
  assert.match(anthropicCalls[0].messages[0].content, /IELTS 6.5/);
});
test("giao vien khong xin nhap cho buoi cua giao vien khac", async () => {
  const r = await call({ sessionId: "SES2" });
  assert.equal(r.status, 403);
});
test("thieu khoa AI tren may chu thi bao 503", async () => {
  const saved = env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_API_KEY;
  try { assert.equal((await call({ sessionId: "SES1" })).status, 503); } finally { env.ANTHROPIC_API_KEY = saved; }
});
test("AI loi thi bao 502, khong tra ve gi", async () => {
  anthropicOk = false;
  try { assert.equal((await call({ sessionId: "SES1" })).status, 502); } finally { anthropicOk = true; }
});
test("core: prompt khong chua HTML, textOf ghep cac khoi text", () => {
  const input = buildDraftInput({ session: SESSION, student: { fullName: "A" }, course: null, rc: null });
  assert.match(input.system, /Không dùng HTML/);
  assert.equal(textOf({ content: [{ type: "text", text: "a" }, { type: "tool_use" }, { type: "text", text: "b" }] }), "a\nb");
});
