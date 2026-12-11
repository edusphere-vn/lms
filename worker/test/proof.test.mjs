// Class photo routes with a fake R2 bucket and a fake Firestore: node --test worker/test/proof.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import worker from "../src/index.js";
import { imageType } from "../src/proof.js";

const b64u = (b) => Buffer.from(b).toString("base64url");
const tokenKeys = generateKeyPairSync("rsa", { modulusLength: 2048 }), saKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...tokenKeys.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }, PID = "esvn-lms";
function idToken(claims = {}) {
  const now = Math.floor(Date.now() / 1000), hd = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }));
  const p = b64u(JSON.stringify({ aud: PID, iss: `https://securetoken.google.com/${PID}`, sub: "uid-1", iat: now, exp: now + 3600, role: "teacher", teacherId: "T1", ...claims }));
  return `${hd}.${p}.${b64u(createSign("RSA-SHA256").update(`${hd}.${p}`).sign(tokenKeys.privateKey))}`;
}
const objects = new Map();
const PROOFS = {
  put: async (key, body, opts) => { objects.set(key, { body: new Uint8Array(body), httpMetadata: opts.httpMetadata }); },
  get: async (key) => { const o = objects.get(key); return o ? { body: o.body, httpMetadata: o.httpMetadata } : null; },
  delete: async (key) => { objects.delete(key); },
};
const env = { PROJECT_ID: PID, ALLOWED_ORIGINS: "https://lms.edusphere.vn", PROOFS,
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "sa@x", private_key: saKeys.privateKey.export({ type: "pkcs8", format: "pem" }) }) };
const docs = {
  CL1: { teacherId: "T1", locked: false }, CL2: { teacherId: "T2" }, CL3: { teacherId: "T1", locked: true },
};
const patches = [];
const fs = (v) => typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };
globalThis.fetch = async (url, init = {}) => {
  url = String(url); const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (url.includes("securetoken@system")) return ok({ keys: [jwk] });
  if (url === "https://oauth2.googleapis.com/token") return ok({ access_token: "t" });
  const m = url.match(/\/documents\/sessions\/([^?]+)(\?.*)?$/);
  if (m && init.method === "GET") { const d = docs[m[1]]; if (!d) return new Response("{}", { status: 404 });
    const fields = Object.fromEntries(Object.entries(d).filter(([k]) => k !== "proof").map(([k, v]) => [k, fs(v)]));
    if (d.proof) fields.proof = { mapValue: { fields: { key: { stringValue: d.proof.key }, type: { stringValue: "image/jpeg" } } } };
    return ok({ name: `x/sessions/${m[1]}`, fields }); }
  if (m && init.method === "PATCH") { const body = JSON.parse(init.body); patches.push({ id: m[1], body }); docs[m[1]].proof = { key: body.fields.proof.mapValue.fields.key.stringValue }; return ok({}); }
  return new Response("{}", { status: 404 });
};
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const upload = (id, bytes = JPEG, claims = {}) => worker.fetch(new Request("https://api.x/api/proof/upload", { method: "POST", headers: { authorization: `Bearer ${idToken(claims)}`, origin: "https://lms.edusphere.vn", "content-type": "image/jpeg", "x-session-id": id }, body: bytes }), env);
const get = (id, claims = {}) => worker.fetch(new Request("https://api.x/api/proof/get", { method: "POST", headers: { authorization: `Bearer ${idToken(claims)}`, origin: "https://lms.edusphere.vn", "content-type": "application/json" }, body: JSON.stringify({ sessionId: id }) }), env);

test("image type is read from the bytes, not the header", () => {
  assert.equal(imageType(JPEG.buffer), "image/jpeg");
  assert.equal(imageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer), "image/png");
  assert.equal(imageType(new TextEncoder().encode("<svg onload=x>").buffer), null);
});
test("teacher uploads a photo for their own class; it is stored and linked to the class", async () => {
  const r = await upload("CL1"); assert.equal(r.status, 200);
  const p = await r.json(); assert.match(p.key, /^proof\/CL1\/\d+\.jpeg$/); assert.equal(p.size, JPEG.length);
  assert.ok(objects.has(p.key)); assert.equal(patches.at(-1).id, "CL1");
  const g = await get("CL1"); assert.equal(g.status, 200); assert.equal(g.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await g.arrayBuffer()), JPEG);
  assert.equal(g.headers.get("access-control-allow-origin"), "https://lms.edusphere.vn");
});
test("a new photo replaces the old one in storage", async () => {
  const first = [...objects.keys()].find((k) => k.startsWith("proof/CL1/"));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await upload("CL1")).status, 200);
  assert.ok(!objects.has(first)); assert.equal([...objects.keys()].filter((k) => k.startsWith("proof/CL1/")).length, 1);
});
test("not allowed: other teacher's class, closed payroll, wrong file, too large, student", async () => {
  assert.equal((await upload("CL2")).status, 403);
  assert.equal((await get("CL2")).status, 403);
  assert.equal((await upload("CL3")).status, 403);
  assert.equal((await upload("CL3", JPEG, { role: "admin" })).status, 200, "admin may still add a photo after payroll closed");
  assert.equal((await upload("CL1", new TextEncoder().encode("hello"))).status, 415);
  const big = new Uint8Array(500 * 1024); big.set(JPEG);
  assert.equal((await upload("CL1", big)).status, 413);
  assert.equal((await upload("CL1", JPEG, { role: "student" })).status, 403);
  assert.equal((await upload("bad id!")).status, 400);
});
test("without the R2 binding the API says photo storage is not set up", async () => {
  const r = await worker.fetch(new Request("https://api.x/api/proof/upload", { method: "POST", headers: { authorization: `Bearer ${idToken()}`, origin: "https://lms.edusphere.vn", "x-session-id": "CL1" }, body: JPEG }), { ...env, PROOFS: undefined });
  assert.equal(r.status, 503);
});
