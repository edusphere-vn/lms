// Homework on screen: question-set editor, "assign to a class" dialog, the teacher's Homework page (check and return)
// and the student's Homework page (do, hand in, see the result). Storage rules are in hw-core.js.
import { API_BASE, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "./firebase.js";
import { callApi } from "./data.js";
import { cleanSet, publicOf, ITEM_TYPES, typeName, needsPhoto, hwState, STATE_LABEL, defaultDue, subId } from "./hw-core.js";
import { shrinkImage } from "./proof.js";
import { h, dmy, pill, toast, norm, safeUrl, todayIso } from "./dom.js";

// ---------- shared ----------
function dialog() {
  let dlg = document.getElementById("hwDialog");
  if (!dlg) { dlg = h("dialog", { id: "hwDialog", class: "class-mat-dialog hw-dialog" }); document.body.append(dlg); }
  return dlg;
}
const show = (dlg) => { if (!dlg.open) dlg.showModal(); };
const label = (text, el) => h("label", { class: "fld" }, h("span", {}, text), el);

export async function uploadHwPhoto(user, sessionId, blob) {
  const res = await fetch(API_BASE + "/api/homework/photo", { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken()}`, "content-type": blob.type || "image/jpeg", "x-session-id": sessionId }, body: blob });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
const photoUrls = new Map();
export function hwPhotoUrl(user, sessionId, sc, key) {
  const k = key || `${sessionId}_${sc}`;
  if (photoUrls.has(k)) return photoUrls.get(k);
  const p = (async () => {
    const res = await fetch(API_BASE + "/api/homework/photo-get", { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken()}`, "content-type": "application/json" }, body: JSON.stringify({ sessionId, sc }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Error ${res.status}`); }
    return URL.createObjectURL(await res.blob());
  })();
  photoUrls.set(k, p); p.catch(() => photoUrls.delete(k));
  return p;
}
function photoImg(user, sessionId, sc, key) {
  const img = h("img", { class: "hw-photo", alt: "Photo of written work" }), a = h("a", { href: "#", class: "hw-photo-link", target: "_blank", rel: "noopener" }, img);
  hwPhotoUrl(user, sessionId, sc, key).then((u) => { img.src = u; a.href = u; }).catch((e) => a.replaceChildren(h("span", { class: "note" }, e.message)));
  return a;
}

// ---------- question-set editor (teacher or admin) ----------
// set: existing { id, ...data } or null. Saves hw_sets/{id} (with answers) and hw_public/{id} (without).
export function openSetEditor({ db, set = null, teacherId = "", courses = [], onSaved = () => {} }) {
  const dlg = dialog(), msg = h("span", { class: "note", role: "status" });
  const items = (set?.items || [{ t: "mcq", q: "", options: ["", ""], answer: 0 }]).map((x) => ({ ...x, options: x.options ? [...x.options] : undefined }));
  const title = h("input", { class: "input-control", id: "hwTitle", value: set?.title || "", placeholder: "e.g. Unit 3 vocabulary" });
  const course = h("select", { class: "input-control", id: "hwCourse" }, h("option", { value: "" }, "All courses"), courses.map((c) => h("option", { value: c.id, selected: c.id === set?.courseId }, c.name || c.id)));
  const level = h("input", { class: "input-control", id: "hwLevel", value: set?.level || "", placeholder: "Level / topic" });
  const note = h("input", { class: "input-control", id: "hwNote", value: set?.note || "", placeholder: "Note for the student (optional)" });
  const list = h("div", { class: "hw-items", id: "hwItems" });
  function itemBox(it, i) {
    const type = h("select", { class: "input-control", "data-hw-type": i, onchange: () => { it.t = type.value; if (it.t === "mcq" && !it.options) { it.options = ["", ""]; it.answer = 0; } paint(); } }, ITEM_TYPES.map(([v, l]) => h("option", { value: v, selected: v === it.t }, l)));
    const q = h("textarea", { class: "input-control", rows: "2", "data-hw-q": i, placeholder: it.t === "link" ? "What to do with the link (optional)" : "Question or task", oninput: () => { it.q = q.value; } }, it.q || "");
    const extra = [];
    if (it.t === "mcq") {
      (it.options || []).forEach((o, j) => extra.push(h("div", { class: "hw-opt" },
        h("input", { type: "radio", name: `hwAns${i}`, checked: Number(it.answer) === j, title: "Right answer", "data-hw-right": `${i}_${j}`, onchange: () => { it.answer = j; } }),
        h("input", { class: "input-control", value: o, placeholder: `Choice ${j + 1}`, "data-hw-opt": `${i}_${j}`, oninput: (e) => { it.options[j] = e.target.value; } }),
        it.options.length > 2 ? h("button", { type: "button", class: "btn btn-soft btn-xs", onclick: () => { it.options.splice(j, 1); if (it.answer >= it.options.length) it.answer = 0; paint(); } }, "✕") : null)));
      if ((it.options || []).length < 6) extra.push(h("button", { type: "button", class: "linkbtn", "data-hw-addopt": i, onclick: () => { it.options.push(""); paint(); } }, "+ Add a choice"));
      extra.push(h("span", { class: "note" }, "Tick the right answer. The LMS marks it for you."));
    }
    if (it.t === "gap") extra.push(h("input", { class: "input-control", value: it.answer || "", "data-hw-gap": i, placeholder: "Right answer (use | between answers that are all right, e.g. am|'m)", oninput: (e) => { it.answer = e.target.value; } }));
    if (it.t === "link") extra.push(h("input", { class: "input-control", type: "url", value: it.url || "", "data-hw-url": i, placeholder: "https://... (Quizlet, YouTube, Google Form...)", oninput: (e) => { it.url = e.target.value; } }));
    if (it.t === "photo") extra.push(h("span", { class: "note" }, "The student takes one photo of their written work (made small before upload)."));
    if (it.t === "text") extra.push(h("span", { class: "note" }, "The student types the answer. You read it and comment."));
    return h("div", { class: "hw-item", "data-hw-item": i },
      h("div", { class: "hw-item-head" }, h("b", {}, `${i + 1}.`), type,
        h("button", { type: "button", class: "btn btn-soft btn-xs", disabled: i === 0, title: "Move up", onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; paint(); } }, "↑"),
        h("button", { type: "button", class: "btn btn-soft btn-xs", title: "Remove", "data-hw-del": i, onclick: () => { items.splice(i, 1); paint(); } }, "Remove")), q, ...extra);
  }
  function paint() { list.replaceChildren(...items.map(itemBox)); }
  const add = h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "hwAddItem", onclick: () => { items.push({ t: "text", q: "" }); paint(); list.lastChild?.querySelector("textarea")?.focus(); } }, "+ Add a question");
  const save = h("button", { type: "button", class: "btn btn-primary", id: "hwSaveSet", onclick: async () => {
    const { set: clean, errors } = cleanSet({ title: title.value, courseId: course.value, level: level.value, note: note.value, items });
    if (errors.length) { msg.className = "msg err"; msg.textContent = errors[0]; return; }
    save.disabled = true; msg.className = "note"; msg.textContent = "Saving...";
    const id = set?.id || `${teacherId || "ADM"}_${Date.now().toString(36)}`, owner = set ? (set.teacherId ?? teacherId) : teacherId, at = Date.now();
    try {
      await setDoc(doc(db, "hw_sets", id), { ...clean, teacherId: owner, updatedAt: at });
      await setDoc(doc(db, "hw_public", id), { ...publicOf(clean), teacherId: owner, updatedAt: at });
      dlg.close(); toast(`Saved: ${clean.title}`); onSaved({ id, ...clean, teacherId: owner, updatedAt: at });
    } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); save.disabled = false; }
  } }, "Save question set");
  dlg.replaceChildren(h("h3", {}, set ? "Edit homework" : "New homework"),
    h("p", { class: "note" }, "Write it once, then give it to any class. Students see the questions, never the answers."),
    h("div", { class: "fld-row" }, label("Title", title), label("Course", course)), h("div", { class: "fld-row" }, label("Level / topic", level), label("Note", note)),
    list, h("div", { style: "margin-top:8px" }, add),
    h("div", { class: "class-mat-foot" }, msg, h("button", { type: "button", class: "btn btn-secondary", onclick: () => dlg.close() }, "Cancel"), save));
  paint(); show(dlg);
}

// ---------- give homework to a class ----------
// sets: rows of hw_sets the teacher can see. Writes sessions/{id}.hw = { id, title, due, at, n }.
export function openAssign({ db, session, sets, teacherId = "", courses = [], names = "", onSaved = () => {} }) {
  const dlg = dialog(), msg = h("span", { class: "note", role: "status" });
  let picked = session.hw?.id || "";
  const search = h("input", { type: "search", class: "input-control", id: "hwSearch", placeholder: "Search your homework..." });
  const box = h("div", { class: "hw-pick-list", id: "hwPickList" });
  const due = h("input", { type: "date", class: "input-control", id: "hwDue", value: session.hw?.due || defaultDue(session.date) });
  const paint = () => {
    const q = norm(search.value), shown = sets.filter((x) => !q || norm(`${x.title} ${x.courseId || ""} ${x.level || ""}`).includes(q)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    box.replaceChildren(...(shown.length ? shown.map((x) => h("label", { class: "hw-pick" + (x.id === picked ? " on" : ""), "data-hw-pick": x.id },
      h("input", { type: "radio", name: "hwPick", checked: x.id === picked, onchange: () => { picked = x.id; paint(); } }),
      h("span", { class: "hw-pick-main" }, h("b", {}, x.title), h("span", { class: "note" }, [`${(x.items || []).length} questions`, x.courseId, x.level, x.teacherId && x.teacherId !== teacherId ? "by another teacher" : null].filter(Boolean).join(" · "))),
      x.teacherId === teacherId || !teacherId ? h("button", { type: "button", class: "linkbtn", onclick: (e) => { e.preventDefault(); openSetEditor({ db, set: x, teacherId, courses, onSaved: (n) => { Object.assign(x, n); openAssign({ db, session, sets, teacherId, courses, names, onSaved }); } }); } }, "Edit") : null))
      : [h("p", { class: "note" }, sets.length ? "Nothing matches." : "No homework yet. Make the first one.")]));
  };
  search.oninput = paint;
  const neu = h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "hwNewSet", onclick: () => openSetEditor({ db, teacherId, courses, onSaved: (n) => { sets.unshift(n); picked = n.id; openAssign({ db, session: { ...session, hw: { ...(session.hw || {}), id: n.id, due: due.value } }, sets, teacherId, courses, names, onSaved }); } }) }, "+ New homework");
  const save = h("button", { type: "button", class: "btn btn-primary", id: "hwAssignSave", onclick: async () => {
    const x = sets.find((y) => y.id === picked);
    if (!x) { msg.className = "msg err"; msg.textContent = "Choose a homework first."; return; }
    if (!due.value) { msg.className = "msg err"; msg.textContent = "Choose the due date."; return; }
    const hw = { id: x.id, title: x.title, due: due.value, at: Date.now(), n: (x.items || []).length, photo: needsPhoto(x) };
    save.disabled = true;
    try { await updateDoc(doc(db, "sessions", session.id), { hw }); dlg.close(); toast(`Homework given: ${x.title}`); onSaved(hw); }
    catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); save.disabled = false; }
  } }, "Give homework");
  const remove = session.hw?.id ? h("button", { type: "button", class: "btn btn-soft", id: "hwRemove", onclick: async () => {
    try { await updateDoc(doc(db, "sessions", session.id), { hw: null }); dlg.close(); toast("Homework removed"); onSaved(null); } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); }
  } }, "Remove") : null;
  dlg.replaceChildren(h("h3", {}, `Homework · ${names || session.date}`), h("p", { class: "note" }, `Class on ${dmy(session.date)}. The student sees it on their Homework page.`),
    h("div", { class: "class-mat-row" }, search, neu), box, h("div", { class: "class-mat-row" }, label("Due date", due)),
    h("div", { class: "class-mat-foot" }, msg, remove, h("button", { type: "button", class: "btn btn-secondary", onclick: () => dlg.close() }, "Cancel"), save));
  paint(); show(dlg);
}

// the small homework line shown on a class (teacher report)
export function hwLine(session, { onAssign } = {}) {
  const hw = session.hw;
  return h("div", { class: "hw-line", "data-hw-line": session.id },
    hw?.id ? [pill("Homework", "indigo"), h("b", {}, hw.title), h("span", { class: "note" }, `due ${dmy(hw.due)}`)] : h("span", { class: "note" }, "No homework for this class."),
    onAssign ? h("button", { type: "button", class: "linkbtn", "data-hw-assign": session.id, onclick: onAssign }, hw?.id ? "Change" : "Give homework") : null);
}

// one item with the student's answer (read only), used by teacher check and student result
function answerView(it, i, sub, { showRight = false } = {}) {
  const a = sub?.answers?.[String(i)], mark = sub?.marks?.[String(i)];
  let body;
  if (it.t === "mcq") body = h("div", { class: "hw-mcq-view" }, (it.options || []).map((o, j) => { const mine = a !== undefined && Number(a) === j, right = showRight && Number(it.answer) === j;
    return h("div", { class: "hw-mcq-opt" + (mine ? " picked" : "") }, h("span", { class: "mono" }, `${"ABCDEF"[j]}.`), h("span", {}, o), mine ? h("span", { class: "note" }, "← chosen") : null, right ? h("span", { class: "hw-right" }, "✓ right answer") : null); }));
  else if (it.t === "gap") body = h("p", {}, h("span", { class: "hw-ans" }, a ?? "—"), showRight && it.answer ? h("span", { class: "note" }, `  (right: ${String(it.answer).split("|").join(" / ")})`) : null);
  else if (it.t === "text") body = h("p", { class: "hw-ans hw-text" }, a || "—");
  else if (it.t === "link") body = safeUrl(it.url) ? h("a", { href: it.url, target: "_blank", rel: "noopener noreferrer" }, "Open link") : null;
  else body = h("span", { class: "note" }, "See the photo below.");
  return h("div", { class: "hw-q", "data-hw-view": i }, h("div", { class: "hw-q-head" }, h("b", {}, `${i + 1}. `), h("span", {}, it.q || typeName(it.t)),
    mark === true ? pill("Right", "emerald") : mark === false ? pill("Wrong", "rose") : null), body);
}

// ---------- teacher page ----------
// ctx: { db, user, teacherId, sessions, nameOf, courses, sets (array, shared and mutated), onChange }
export async function renderTeacherHomework(el, ctx) {
  const { db, user, teacherId, nameOf } = ctx;
  el.replaceChildren(h("p", { class: "note" }, "Loading homework..."));
  const subs = (await getDocs(query(collection(db, "hw_subs"), where("teacherId", "==", teacherId)))).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.submittedAt);
  let tab = "check", open = null;
  const chips = h("div", { class: "chips", id: "hwChips" }), body = h("div", {});
  const counts = () => ({ check: subs.filter((x) => x.status !== "returned").length, done: subs.filter((x) => x.status === "returned").length, sets: ctx.sets.length });
  function subRow(x) {
    const st = x.status === "returned" ? ["Checked", "emerald"] : ["To check", "amber"];
    const row = h("div", { class: "rep-row" + (open === x.id ? " open" : ""), "data-sub": x.id },
      h("button", { type: "button", class: "rep-head hw-head", onclick: () => { open = open === x.id ? null : x.id; paint(); } },
        h("span", {}, h("b", {}, nameOf(x.sc)), h("span", { class: "note" }, ` ${x.title}`)), h("span", { class: "note mono" }, `Handed in ${new Date(x.submittedAt).toLocaleDateString("en-GB")}`),
        x.auto?.total ? h("span", { class: "mono" }, `Quiz ${x.auto.right}/${x.auto.total}`) : h("span", {}), pill(...st), h("span", { class: "chev" }, open === x.id ? "▴" : "▾")));
    if (open === x.id) row.append(checkPanel(x));
    return row;
  }
  function checkPanel(x) {
    const set = ctx.sets.find((s) => s.id === x.hwId), msg = h("span", { class: "note", role: "status" });
    const score = h("input", { class: "input-control", id: "hwScore", value: x.score || (x.auto?.total ? `${x.auto.right}/${x.auto.total}` : ""), placeholder: "Score, e.g. 8/10 or Good" });
    const comment = h("textarea", { class: "input-control", id: "hwComment", rows: "3", placeholder: "What was good, what to fix" }, x.comment || "");
    const ret = h("button", { type: "button", class: "btn btn-primary", id: "hwReturn", onclick: async () => {
      ret.disabled = true; const data = { score: score.value.trim(), comment: comment.value.trim(), status: "returned", returnedAt: Date.now() };
      try { await updateDoc(doc(db, "hw_subs", x.id), data); Object.assign(x, data); toast(`Returned to ${nameOf(x.sc)}`); open = null; paint(); ctx.onChange?.(); }
      catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); ret.disabled = false; }
    } }, x.status === "returned" ? "Save changes" : "Return to student");
    return h("div", { class: "rep-body hw-body hw-check" },
      h("div", { class: "hw-sheet" }, set ? set.items.map((it, i) => answerView(it, i, x, { showRight: true })) : h("p", { class: "note" }, "This homework was deleted."),
        x.photo?.key ? photoImg(user, x.sessionId, x.sc, x.photo.key) : null),
      h("div", { class: "hw-grade" }, label("Score", score), label("Comment", comment), h("div", { class: "rep-actions" }, msg, ret)));
  }
  function setsView() {
    const add = h("button", { type: "button", class: "btn btn-primary btn-xs", id: "hwNewSetPage", onclick: () => openSetEditor({ db, teacherId, courses: ctx.courses, onSaved: (n) => { ctx.sets.unshift(n); paint(); } }) }, "+ New homework");
    const mine = [...ctx.sets].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return [h("div", { class: "page-toolbar" }, h("span", { class: "note" }, "Your homework and the centre's. Make one, then give it to any class from Class reports."), add),
      h("div", { class: "hw-set-grid", id: "hwSets" }, mine.length ? mine.map((x) => h("div", { class: "material-card", "data-set": x.id },
        h("div", { class: "spread" }, pill(`${(x.items || []).length} questions`, "blue"), h("span", { class: "mono note" }, x.courseId || "All courses")),
        h("h4", { class: "hw-set-title" }, x.title), h("p", { class: "note" }, [...new Set((x.items || []).map((it) => typeName(it.t)))].join(", ")),
        x.teacherId === teacherId ? h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-edit-set": x.id, onclick: () => openSetEditor({ db, set: x, teacherId, courses: ctx.courses, onSaved: (n) => { Object.assign(x, n); paint(); } }) }, "Edit") : h("span", { class: "note" }, x.teacherId ? "By another teacher" : "From the centre")))
        : [h("div", { class: "card empty" }, h("p", { class: "note" }, "No homework yet."))])];
  }
  function paint() {
    const c = counts();
    chips.replaceChildren(...[["check", "To check"], ["done", "Checked"], ["sets", "My homework"]].map(([k, l]) => h("button", { type: "button", class: "chip" + (tab === k ? " on" : ""), "data-hw-tab": k, onclick: () => { tab = k; open = null; paint(); } }, l, " ", h("span", { class: "count" }, String(c[k])))));
    if (tab === "sets") { body.replaceChildren(...setsView()); return; }
    const list = subs.filter((x) => (tab === "check") === (x.status !== "returned")).sort((a, b) => (tab === "check" ? a.submittedAt - b.submittedAt : (b.returnedAt || 0) - (a.returnedAt || 0)));
    body.replaceChildren(h("div", { class: "rep-list", id: "hwSubs" }, ...(list.length ? list.map(subRow) : [h("div", { class: "card empty" }, h("p", { class: "note" }, tab === "check" ? "Nothing to check. Handed-in homework shows here." : "Nothing checked yet."))])));
  }
  el.replaceChildren(h("div", { class: "page-toolbar" }, chips), body); paint();
  return { toCheck: () => counts().check };
}

// ---------- student page ----------
// ctx: { db, user, sc, sessions, teachers }
export async function loadStudentSubs(db, sc) {
  return (await getDocs(query(collection(db, "hw_subs"), where("sc", "==", sc)))).docs.map((d) => ({ id: d.id, ...d.data() }));
}
export const studentTodo = (sessions, subs, sc, today = todayIso()) =>
  sessions.filter((s) => s.hw?.id && ["todo", "late"].includes(hwState(s, subs.find((x) => x.id === subId(s.id, sc)), today))).length;
export async function renderStudentHomework(el, ctx) {
  const { db, user, sc, sessions, teachers = {} } = ctx, today = todayIso();
  el.replaceChildren(h("p", { class: "note" }, "Loading homework..."));
  const subs = await loadStudentSubs(db, sc).catch(() => []);
  const subOf = (s) => subs.find((x) => x.id === subId(s.id, sc));
  const list = sessions.filter((s) => s.hw?.id).sort((a, b) => (b.hw.due || "").localeCompare(a.hw.due || "") || (b.date || "").localeCompare(a.date || ""));
  let open = null;
  const box = h("div", { class: "rep-list", id: "hwList" });
  const publicCache = new Map();
  const loadSet = (id) => { if (!publicCache.has(id)) publicCache.set(id, getDoc(doc(db, "hw_public", id)).then((d) => (d.exists() ? d.data() : null))); return publicCache.get(id); };
  function row(s) {
    const sub = subOf(s), st = hwState(s, sub, today), [l, k] = STATE_LABEL[st];
    const r = h("div", { class: "rep-row" + (open === s.id ? " open" : ""), "data-hw": s.id, "data-state": st },
      h("button", { type: "button", class: "rep-head hw-head", onclick: () => { open = open === s.id ? null : s.id; paint(); } },
        h("span", {}, h("b", {}, s.hw.title), h("span", { class: "note" }, ` · class ${dmy(s.date)}${teachers[s.teacherId] ? " · " + teachers[s.teacherId] : ""}`)),
        h("span", { class: "note mono" }, `Due ${dmy(s.hw.due)}`), sub?.status === "returned" && sub.score ? h("span", { class: "mono" }, sub.score) : sub?.auto?.total && sub.submittedAt ? h("span", { class: "mono" }, `Quiz ${sub.auto.right}/${sub.auto.total}`) : h("span", {}), pill(l, k), h("span", { class: "chev" }, open === s.id ? "▴" : "▾")));
    if (open === s.id) { const p = h("div", { class: "rep-body hw-body" }, h("p", { class: "note" }, "Loading...")); r.append(p); loadSet(s.hw.id).then((set) => p.replaceChildren(set ? (sub?.submittedAt ? result(s, set, sub) : form(s, set, sub)) : h("p", { class: "note" }, "This homework is no longer available."))); }
    return r;
  }
  function result(s, set, sub) {
    const again = sub.status !== "returned" ? h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "hwEdit", onclick: () => { sub.submittedAt = 0; paint(); } }, "Change my answers") : null;
    return h("div", { class: "hw-result" },
      sub.status === "returned" ? h("div", { class: "hw-feedback", id: "hwFeedback" }, h("div", {}, h("span", { class: "k" }, "Score "), h("b", {}, sub.score || "—")), sub.comment ? h("p", {}, sub.comment) : null)
        : h("p", { class: "note" }, "Handed in. Your teacher will check it.", sub.auto?.total ? ` Quiz: ${sub.auto.right}/${sub.auto.total} right.` : ""),
      set.items.map((it, i) => answerView(it, i, sub)), sub.photo?.key ? photoImg(user, s.id, sc, sub.photo.key) : null, again);
  }
  function form(s, set, sub) {
    const msg = h("span", { class: "note", role: "status" }), answers = { ...(sub?.answers || {}) };
    let photoKey = sub?.photo?.key || "";
    const photoBox = h("div", { class: "hw-photo-box" }, photoKey ? photoImg(user, s.id, sc, photoKey) : null);
    const fields = set.items.map((it, i) => {
      const k = String(i); let input = null;
      if (it.t === "mcq") input = h("div", { class: "hw-mcq" }, (it.options || []).map((o, j) => h("label", { class: "hw-choice" }, h("input", { type: "radio", name: `q${i}`, value: j, "data-hw-a": `${i}_${j}`, checked: answers[k] !== undefined && Number(answers[k]) === j, onchange: () => { answers[k] = j; } }), h("span", {}, o))));
      if (it.t === "gap") input = h("input", { class: "input-control", "data-hw-a": i, value: answers[k] ?? "", placeholder: "Your answer", oninput: (e) => { answers[k] = e.target.value; } });
      if (it.t === "text") input = h("textarea", { class: "input-control", rows: "4", "data-hw-a": i, placeholder: "Write your answer", oninput: (e) => { answers[k] = e.target.value; } }, answers[k] ?? "");
      if (it.t === "link") input = safeUrl(it.url) ? h("a", { class: "btn btn-secondary btn-xs", href: it.url, target: "_blank", rel: "noopener noreferrer" }, "Open the exercise") : null;
      if (it.t === "photo") {
        const file = h("input", { type: "file", accept: "image/*", capture: "environment", "data-hw-photo": s.id, hidden: true, onchange: async () => {
          const f = file.files?.[0]; if (!f) return; msg.className = "note"; msg.textContent = "Sending the photo...";
          try { const small = await shrinkImage(f, { target: 150 * 1024, maxSide: 1600 }); const p = await uploadHwPhoto(user, s.id, small); photoKey = p.key; photoBox.replaceChildren(photoImg(user, s.id, sc, p.key)); msg.textContent = "Photo added."; }
          catch (err) { msg.className = "msg err"; msg.textContent = "Photo not sent: " + err.message; }
        } });
        input = h("div", {}, file, h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => file.click() }, "Take or choose a photo"), photoBox);
      }
      return h("div", { class: "hw-q", "data-hw-q": i }, h("div", { class: "hw-q-head" }, h("b", {}, `${i + 1}. `), h("span", {}, it.q || typeName(it.t))), input);
    });
    const send = h("button", { type: "button", class: "btn btn-primary", id: "hwSubmit", onclick: async () => {
      if (needsPhoto(set) && !photoKey) { msg.className = "msg err"; msg.textContent = "Add a photo of your written work first."; return; }
      send.disabled = true; msg.className = "note"; msg.textContent = "Handing in...";
      try {
        const out = await callApi(user, "/api/homework/submit", { sessionId: s.id, answers });
        const fresh = await loadStudentSubs(db, sc); subs.splice(0, subs.length, ...fresh);
        toast(out.auto?.total ? `Handed in. Quiz: ${out.auto.right}/${out.auto.total} right.` : "Handed in."); ctx.onChange?.(); paint();
      } catch (err) { msg.className = "msg err"; msg.textContent = "Not handed in: " + err.message; send.disabled = false; }
    } }, "Hand in");
    return h("div", { class: "hw-form" }, set.note ? h("p", { class: "note" }, set.note) : null, fields, h("div", { class: "rep-actions" }, msg, send));
  }
  function paint() { box.replaceChildren(...(list.length ? list.map(row) : [h("div", { class: "card empty" }, h("p", { class: "note" }, "No homework yet. When your teacher gives homework, it shows here."))])); }
  el.replaceChildren(box); paint();
  return { todo: () => list.filter((s) => ["todo", "late"].includes(hwState(s, subOf(s), today))).length };
}
