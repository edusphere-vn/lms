// Class photo (proof that the teacher and the student were in class).
// The picture is shrunk in the browser (about 100 KB JPEG), sent to the Worker, and stored in Cloudflare R2.
// Teachers paste it (Ctrl+V), drop it, choose a file or take a photo on the phone.
import { API_BASE } from "./firebase.js";
import { h } from "./dom.js";

const TARGET = 110 * 1024, MAX_SIDE = 1280;

// Shrink a picture (File/Blob) to a JPEG of about 100 KB. Returns a Blob.
export async function shrinkImage(file, { target = TARGET, maxSide = MAX_SIDE } = {}) {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), out = null;
  for (let round = 0; round < 6; round++) {
    const w = Math.max(1, Math.round(bmp.width * scale)), hgt = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement("canvas"); c.width = w; c.height = hgt;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, hgt); g.drawImage(bmp, 0, 0, w, hgt);
    for (const q of [0.8, 0.68, 0.56, 0.45]) {
      out = await new Promise((res) => c.toBlob(res, "image/jpeg", q));
      if (out && out.size <= target) return out;
    }
    scale *= 0.75;
  }
  return out;
}

export async function uploadPhoto(user, sessionId, blob) {
  const res = await fetch(API_BASE + "/api/proof/upload", { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken()}`, "content-type": blob.type || "image/jpeg", "x-session-id": sessionId }, body: blob });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// Object URL of a class photo (cached for the page's life).
const urls = new Map();
export async function photoUrl(user, s) {
  const key = s.proof?.key; if (!key) return null;
  if (urls.has(key)) return urls.get(key);
  const p = (async () => {
    const res = await fetch(API_BASE + "/api/proof/get", { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken()}`, "content-type": "application/json" }, body: JSON.stringify({ sessionId: s.id }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Error ${res.status}`); }
    return URL.createObjectURL(await res.blob());
  })();
  urls.set(key, p); p.catch(() => urls.delete(key));
  return p;
}

// Small picture that loads itself. onClick opens the large view.
export function photoThumb(user, s, { size = "sm", onClick } = {}) {
  const img = h("img", { alt: "Class photo", class: "proof-img", loading: "lazy" });
  const box = h(onClick ? "button" : "span", { type: onClick ? "button" : null, class: `proof-thumb ${size}`, "data-proof": s.id, title: "Class photo", onclick: onClick || null }, img);
  photoUrl(user, s).then((u) => { if (u) img.src = u; }).catch(() => { box.classList.add("gone"); box.title = "Photo not available"; });
  return box;
}

// Large view with details; admin can mark the photo as not valid.
export function openPhoto(user, s, { names = {}, extra = [] } = {}) {
  let dlg = document.getElementById("proofDialog");
  if (!dlg) { dlg = h("dialog", { id: "proofDialog", class: "proof-dialog" }); document.body.append(dlg); dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); }
  const img = h("img", { alt: "Class photo", class: "proof-full" });
  photoUrl(user, s).then((u) => { if (u) img.src = u; }).catch((e) => img.replaceWith(h("p", { class: "msg err" }, e.message)));
  const at = s.proof?.at ? new Date(s.proof.at).toLocaleString("en-GB") : "";
  dlg.replaceChildren(h("div", { class: "proof-dialog-head" }, h("strong", {}, (s.scs || []).map((x) => names[x] || x).join(", ")), h("span", { class: "note" }, `${s.date} ${s.time || ""}`), h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => dlg.close() }, "Close")),
    img, h("p", { class: "note" }, `Added ${at}${s.proof?.size ? ` · ${Math.round(s.proof.size / 1024)} KB` : ""}${s.proof?.byRole === "admin" ? " · added by admin" : ""}`), extra.length ? h("div", { class: "row" }, ...extra) : null);
  if (!dlg.open) dlg.showModal();
  return dlg;
}

// Drop zone / current photo for one class. Paste works anywhere on the page while this box is on screen.
// opts: { user, session, disabled, onSaved(proof) }
export function photoField({ user, session, disabled = false, onSaved }) {
  const msg = h("span", { class: "note", role: "status" });
  const file = h("input", { type: "file", accept: "image/*", hidden: true, "data-proof-file": session.id });
  const cam = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
  const box = h("div", { class: "proof-field", "data-proof-field": session.id });
  async function take(blob) {
    if (disabled || !blob) return;
    if (!/^image\//.test(blob.type || "")) { msg.className = "msg err"; msg.textContent = "That is not a picture."; return; }
    msg.className = "note"; msg.textContent = "Shrinking and uploading...";
    box.classList.add("busy");
    try {
      const small = await shrinkImage(blob).catch(() => blob);
      const proof = await uploadPhoto(user, session.id, small);
      session.proof = proof; msg.textContent = ""; paint(); onSaved?.(proof);
    } catch (e) { msg.className = "msg err"; msg.textContent = "Photo not saved: " + e.message; }
    box.classList.remove("busy");
  }
  file.onchange = () => take(file.files[0]); cam.onchange = () => take(cam.files[0]);
  const onPaste = (e) => {
    if (!box.isConnected) { document.removeEventListener("paste", onPaste); return; }
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); take(item.getAsFile()); }
  };
  document.addEventListener("paste", onPaste);
  box.addEventListener("dragover", (e) => { e.preventDefault(); box.classList.add("over"); });
  box.addEventListener("dragleave", () => box.classList.remove("over"));
  box.addEventListener("drop", (e) => { e.preventDefault(); box.classList.remove("over"); take(e.dataTransfer.files[0]); });
  function paint() {
    if (session.proof?.key && !session.proof.invalid) {
      box.replaceChildren(photoThumb(user, session, { size: "lg", onClick: () => openPhoto(user, session) }),
        h("div", { class: "proof-meta" }, h("span", { class: "note" }, `Added ${new Date(session.proof.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · ${Math.round((session.proof.size || 0) / 1024)} KB`),
          disabled ? null : h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => file.click() }, "Change")), file, cam, msg);
    } else {
      box.replaceChildren(h("div", { class: "proof-drop" + (session.proof?.invalid ? " invalid" : "") },
        h("strong", {}, session.proof?.invalid ? "Admin marked the photo as not valid. Add a new one." : "Press Ctrl+V to paste your screenshot"),
        h("span", { class: "note" }, "or drag the picture here"),
        h("div", { class: "row", style: "justify-content:center" }, h("button", { type: "button", class: "btn btn-secondary btn-xs", disabled, "data-proof-choose": session.id, onclick: () => file.click() }, "Choose file"), h("button", { type: "button", class: "btn btn-secondary btn-xs", disabled, onclick: () => cam.click() }, "Take photo"))), file, cam, msg);
    }
  }
  paint();
  return box;
}
