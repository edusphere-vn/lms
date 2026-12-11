// Class materials on screen: the links of a class, and the dialog where the admin or a teacher sets them.
// Rules and storage are in class-materials-core.js.
import { doc, updateDoc } from "./firebase.js";
import { itemsFor, mergeEdit, MAX_CLASS_MATERIALS } from "./class-materials-core.js";
import { h, safeUrl, norm } from "./dom.js";
import { typeLabel } from "./materials-view.js";

// a row of link chips; empty list shows `empty` (or nothing)
export function materialLinks(list, { empty = null, attrs = {} } = {}) {
  const ok = (list || []).filter((m) => safeUrl(m.url));
  if (!ok.length) return empty ? h("span", { class: "note", ...attrs }, empty) : null;
  return h("div", { class: "class-mat-links", ...attrs }, ok.map((m) => h("a", { class: "class-mat-link", href: m.url, target: "_blank", rel: "noopener noreferrer", title: m.url }, "📎 ", m.title || m.url)));
}

// The dialog. teacherId set = a teacher (sees and edits their own items and the shared ones); empty = admin (edits all).
// library: rows of /materials to pick from. onSaved(newList) after the student doc is written.
export function openClassMaterials({ db, sc, student, library = [], teacherId = "", teacherNames = {}, by = "", onSaved = () => {} }) {
  let dlg = document.getElementById("classMatDialog");
  if (!dlg) { dlg = h("dialog", { id: "classMatDialog", class: "class-mat-dialog" }); document.body.append(dlg); dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); }
  const all = Array.isArray(student?.classMaterials) ? student.classMaterials : [];
  let items = (teacherId ? itemsFor(student, teacherId) : all).map((x) => ({ ...x }));
  const others = teacherId ? all.filter((it) => it.teacherId && it.teacherId !== teacherId) : [];
  const msg = h("span", { class: "note", role: "status" }), listBox = h("div", { class: "class-mat-list", id: "classMatList" });
  const lib = library.filter((m) => safeUrl(m.url)).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  const search = h("input", { type: "search", class: "input-control", id: "classMatSearch", placeholder: "Search the library..." });
  const pick = h("select", { class: "input-control", id: "classMatPick" });
  const fillPick = () => { const q = norm(search.value); pick.replaceChildren(h("option", { value: "" }, lib.length ? "Choose from the library" : "The library is empty"),
    ...lib.filter((m) => !q || norm(`${m.title} ${m.courseId || ""} ${m.level || ""}`).includes(q)).map((m) => h("option", { value: m.id || m.materialId }, `${m.title || m.id}${m.courseId ? " · " + m.courseId : ""}${m.type ? " · " + typeLabel(m.type) : ""}`))); };
  search.oninput = fillPick; fillPick();
  const title = h("input", { type: "text", class: "input-control", id: "classMatTitle", placeholder: "Name, e.g. Oxford Discovery 2 (PDF)" });
  const url = h("input", { type: "url", class: "input-control", id: "classMatUrl", placeholder: "https://..." });
  const stamp = (x) => ({ ...x, by: by || (teacherId ? teacherId : "admin"), at: Date.now(), ...(teacherId ? { teacherId } : {}) });
  const add = (x) => {
    if (items.some((it) => it.url === x.url)) { msg.className = "note warn"; msg.textContent = "This link is already on the list."; return false; }
    if (items.length + others.length >= MAX_CLASS_MATERIALS) { msg.className = "note warn"; msg.textContent = `At most ${MAX_CLASS_MATERIALS} links per class.`; return false; }
    items.push(stamp(x)); msg.className = "note"; msg.textContent = "Added. Press Save to keep it."; paint(); return true;
  };
  const addPick = h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "classMatAddPick", onclick: () => {
    const m = lib.find((x) => (x.id || x.materialId) === pick.value); if (!m) { msg.className = "note warn"; msg.textContent = "Choose a material first."; return; }
    if (add({ title: m.title || m.id, url: m.url, materialId: m.id || m.materialId })) pick.value = ""; } }, "Add");
  const addLink = h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "classMatAddLink", onclick: () => {
    const u = url.value.trim(); if (!safeUrl(u)) { msg.className = "note warn"; msg.textContent = "The link must start with https:// and have no spaces."; return; }
    if (add({ title: title.value.trim() || u, url: u })) { title.value = ""; url.value = ""; } } }, "Add link");
  function paint() {
    listBox.replaceChildren(...(items.length ? items.map((it, i) => h("div", { class: "class-mat-item", "data-mat-url": it.url },
      h("a", { href: it.url, target: "_blank", rel: "noopener noreferrer", class: "ellipsis" }, "📎 ", it.title || it.url),
      !teacherId ? h("span", { class: "note" }, it.teacherId ? `Only ${teacherNames[it.teacherId] || it.teacherId}` : "All teachers") : it.teacherId ? null : h("span", { class: "note" }, "From the centre"),
      h("button", { type: "button", class: "btn btn-soft btn-xs", "data-mat-remove": i, onclick: () => { items.splice(i, 1); msg.className = "note"; msg.textContent = "Removed. Press Save to keep it."; paint(); } }, "Remove")))
      : [h("p", { class: "note", style: "margin:0" }, "No materials for this class yet.")]));
  }
  const save = h("button", { type: "button", class: "btn btn-primary", id: "classMatSave", onclick: async () => {
    save.disabled = true; msg.className = "note"; msg.textContent = "Saving...";
    const next = mergeEdit(all, teacherId, items);
    try { await updateDoc(doc(db, "students", sc), { classMaterials: next }); student.classMaterials = next; onSaved(next); dlg.close(); }
    catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); save.disabled = false; }
  } }, "Save");
  dlg.replaceChildren(
    h("h3", {}, `Class materials · ${student?.fullName || sc}`),
    h("p", { class: "note" }, "These links show on every class from now on, for the teacher and the student. Classes already reported keep the links they had."),
    listBox,
    h("div", { class: "fld-label", style: "margin-top:14px" }, "Add from the library"),
    h("div", { class: "class-mat-row" }, search, pick, addPick),
    h("div", { class: "fld-label", style: "margin-top:10px" }, "Or add your own link"),
    h("div", { class: "class-mat-row" }, title, url, addLink),
    h("div", { class: "class-mat-foot" }, msg, h("button", { type: "button", class: "btn btn-secondary", onclick: () => dlg.close() }, "Cancel"), save));
  paint();
  if (!dlg.open) dlg.showModal();
}
