// Tab "Lịch giáo viên": lưới kiểu Google Sheet (chọn vùng, gõ để sửa, copy/paste TSV, kéo ô điền, hoàn tác).
// Dữ liệu: schedule/{teacherId} = { teacherId, cells: { "<cột>_<HHMM>": {t, k?} }, updatedAt }. Lịch lặp hằng tuần.
import { collection, getDocs, doc, setDoc } from "./firebase.js";
import { namesOf, rowsOf } from "./data.js";
import * as G from "./grid-core.js";
import { openScheduleImport } from "./schedule-import.js";
import { openGenerate } from "./session-gen.js";
import { planSync, applySync, syncWindow } from "./session-sync.js";
import { openRcTools } from "./rc-admin.js";

let cleanup = null;   // go bo cac listener cua lan ve truoc
export const leaveSchedule = () => { cleanup?.(); cleanup = null; };

export async function renderSchedule(main, { db, h, alive = () => true, dlg, reload }) {
  cleanup?.();
  const [tSnap, sSnap, eSnap, schSnap] = await Promise.all(["teachers", "students", "enrollments", "schedule"].map((c) => getDocs(collection(db, c))));
  if (!alive()) return;
  const teachers = namesOf(tSnap).sort((a, b) => a.name.localeCompare(b.name));
  if (!teachers.length) { main.append(h("div", { class: "wrap empty" }, "No teachers yet. Add teachers first under Lists → Teachers.")); return; }
  const sched = {}; for (const t of teachers) sched[t.id] = {};
  for (const d of schSnap.docs) if (sched[d.id]) sched[d.id] = d.data().cells || {};
  // Mau o theo khoa hoc cua hoc vien (khop theo ten, bo dau): IELTS hong, con lai xanh.
  const nameOf = new Map(rowsOf(sSnap).map((s) => [s.id, s.fullName]));
  const courseByName = new Map();
  for (const d of eSnap.docs) { const e = d.data(), n = nameOf.get(e.sc); if (n) courseByName.set(G.normName(n), e.courseId || ""); }

  let tid = teachers[0].id;
  let sel = { a: { r: 0, c: 0 }, f: { r: 0, c: 0 } }, editing = null, drag = null, fill = null, clip = null;
  const undo = {}, redo = {}, timers = {};
  const cells = () => sched[tid];
  const R = () => G.rect(sel.a, sel.f);

  const status = h("span", { class: "note", id: "gridStatus" }, "");
  const tabs = h("div", { class: "gtabs" });
  const table = h("table", { class: "grid" });
  const wrapper = h("div", { class: "gridwrap", tabindex: "0", id: "gridwrap", "aria-label": "Schedule grid" }, table);
  const datalist = h("datalist", { id: "stuNames" }, [...new Set(rowsOf(sSnap).map((s) => s.fullName).filter(Boolean))].sort().map((n) => h("option", { value: n })));
  const btn = (label, fn, id) => h("button", { class: "btn btn-secondary btn-xs", id, type: "button", onclick: () => { fn(); wrapper.focus({ preventScroll: true }); } }, label);
  const toolbar = h("div", { class: "toolbar-row gtool", style: "padding:12px 16px;margin:0;border-bottom:1px solid var(--border-color);background:var(--bg-canvas)" },
    h("div", { class: "filter-group" }, btn("Undo", () => undoStep(), "gUndo"), btn("Redo", () => redoStep(), "gRedo"),
      h("span", { class: "note", style: "margin-left:6px" }, "Mark selection:"),
      btn("Auto", () => setKind(undefined), "kAuto"), btn("Not available", () => setKind("na"), "kNa"), btn("Reserved", () => setKind("res"), "kRes")), status);
  const actions = dlg ? h("div", { class: "actions" },
    h("button", { class: "btn btn-secondary", id: "skdImportBtn", type: "button", onclick: () => openScheduleImport({ db, h, dlg, reload }) }, "Import from Excel"),
    h("button", { class: "btn btn-secondary", id: "rcBtn", type: "button", onclick: () => openRcTools({ db, dlg }) }, "Cycles & make-ups"),
    h("button", { class: "btn btn-primary", id: "genBtn", type: "button", onclick: async () => { if (Object.keys(timers).length) await Promise.all(Object.keys(timers).map(flush)); openGenerate({ db, h, dlg }); } }, "Create classes from schedule")) : null;
  main.append(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, tabs), actions),
    h("div", { class: "card" }, toolbar,
      h("div", { style: "padding:10px 16px;border-bottom:1px solid var(--border-color);display:flex;gap:8px;align-items:center;flex-wrap:wrap", class: "note" },
        h("span", {}, "Repeats every week, Vietnam time. Cell colours:"), h("span", { class: "pill pill-blue" }, "ESL"), h("span", { class: "pill pill-rose" }, "IELTS"), h("span", { class: "pill pill-rose", style: "background:#7f1d1d;color:#fff;border-color:#7f1d1d" }, "Not available"), h("span", { class: "pill pill-amber" }, "Reserved")),
      wrapper), datalist,
    h("p", { class: "note" }, "How to use: click a cell and type a name (Enter moves down, Tab moves right). Hold Shift or drag to select. Ctrl+C / Ctrl+V works with Google Sheets too. Drag the small square at the corner to fill. Delete clears, Ctrl+Z undoes. Several students in one cell (group class): separate with commas. Red border = the student is booked at the same time with another teacher."));

  // ---------- luu ----------
  const flush = async (id) => {
    clearTimeout(timers[id]); delete timers[id];
    status.textContent = "Saving...";
    try { await setDoc(doc(db, "schedule", id), { teacherId: id, cells: sched[id], updatedAt: Date.now() }); status.textContent = "Saved"; syncSoon(id); }
    catch (e) { status.textContent = "Could not save: " + (e.code || e.message); }
  };
  // Sau khi lưới của một giáo viên được lưu (và ngừng sửa vài giây): đồng bộ buổi học của riêng giáo viên đó, chỉ ghi phần thay đổi.
  const students = rowsOf(sSnap, "sc"), syncTimers = {};
  const syncSoon = (id) => { clearTimeout(syncTimers[id]); syncTimers[id] = setTimeout(() => syncNow(id), 3000); };
  const syncNow = async (id) => {
    delete syncTimers[id];
    try {
      const plan = await planSync(db, { ...syncWindow(), teacherId: id, schedules: sched, students }), n = await applySync(db, plan);
      if (n && tid === id) status.textContent = `Saved · ${n} class changes synced (${plan.create.length} new, ${plan.update.length} changed, ${plan.remove.length} removed)`;
    } catch (e) { if (tid === id) status.textContent = "Grid saved, but classes could not be synced: " + (e.code || e.message); }
  };
  const saveSoon = () => { clearTimeout(timers[tid]); status.textContent = "Not saved..."; const id = tid; timers[id] = setTimeout(() => flush(id), 600); };
  const mutate = (fn) => {
    const next = fn(cells()); if (next === cells()) return;
    (undo[tid] ||= []).push(JSON.stringify(cells())); if (undo[tid].length > 60) undo[tid].shift(); redo[tid] = [];
    sched[tid] = next; saveSoon(); paint();
  };
  const undoStep = () => { const s = undo[tid]?.pop(); if (s == null) return; (redo[tid] ||= []).push(JSON.stringify(cells())); sched[tid] = JSON.parse(s); saveSoon(); paint(); };
  const redoStep = () => { const s = redo[tid]?.pop(); if (s == null) return; (undo[tid] ||= []).push(JSON.stringify(cells())); sched[tid] = JSON.parse(s); saveSoon(); paint(); };
  const setKind = (k) => { const rc = R(); mutate((cs) => { let out = cs; for (let r = rc.r0; r <= rc.r1; r++) for (let c = rc.c0; c <= rc.c1; c++) { const cur = G.getCell(out, r, c); out = G.setCell(out, r, c, k ? { t: cur?.t || "", k } : cur?.t ? { t: cur.t } : null); } return out; }); };

  // ---------- ve ----------
  const kindOf = (cell) => {
    if (!cell) return "";
    if (cell.k) return cell.k;
    if (!cell.t) return "";
    const course = courseByName.get(G.normName(G.splitNames(cell.t)[0]));
    return course == null ? "plain" : /^IELTS/.test(course) ? "ielts" : "esl";
  };
  function paint() {
    const conflicts = G.findConflicts(sched)[tid] || new Set(), rc = R();
    tabs.replaceChildren(...teachers.map((t) => h("button", { class: "gtab", "aria-current": String(t.id === tid), "data-tid": t.id, onclick: async () => { if (timers[tid]) await flush(tid); tid = t.id; editing = null; paint(); wrapper.focus({ preventScroll: true }); } },
      `${t.name} · ${G.countSlots(sched[t.id])}`)));
    const fillRc = fill?.dst;
    table.replaceChildren(
      h("thead", {}, h("tr", {}, h("th", {}, "VN time"), h("th", {}, "PH time"), G.DAYS.map((d) => h("th", {}, d)))),
      h("tbody", {}, Array.from({ length: G.ROWS }, (_, r) => h("tr", {},
        h("th", { class: "tm" }, G.rowTime(r)), h("th", { class: "tm" }, G.hhmm(G.START_MIN + r * G.STEP + 60)),
        Array.from({ length: G.COLS }, (_, c) => {
          const cell = G.getCell(cells(), r, c), k = G.cellKey(r, c), inSel = r >= rc.r0 && r <= rc.r1 && c >= rc.c0 && c <= rc.c1;
          const cls = ["cell", kindOf(cell), inSel ? "sel" : "", sel.f.r === r && sel.f.c === c ? "focus" : "", conflicts.has(k) ? "conflict" : "",
            fillRc && r >= fillRc.r0 && r <= fillRc.r1 && c >= fillRc.c0 && c <= fillRc.c1 ? "fillprev" : ""].filter(Boolean).join(" ");
          const td = h("td", { class: cls, "data-r": r, "data-c": c, "data-key": k, title: conflicts.has(k) ? "This student is booked at the same time with another teacher" : null });
          if (editing && editing.r === r && editing.c === c) {
            const input = h("input", { class: "cellinput", list: "stuNames", value: editing.text ?? cell?.t ?? "" });
            input.addEventListener("keydown", (e) => {
              if (e.key === "Enter") { e.preventDefault(); commit(input.value, 1, 0); }
              else if (e.key === "Tab") { e.preventDefault(); commit(input.value, 0, e.shiftKey ? -1 : 1); }
              else if (e.key === "Escape") { editing = null; paint(); wrapper.focus({ preventScroll: true }); }
              e.stopPropagation();
            });
            input.addEventListener("blur", () => { if (editing) commit(input.value, 0, 0); });
            td.append(input); queueMicrotask(() => { input.focus(); const n = input.value.length; input.setSelectionRange(n, n); });
          } else td.append(cell?.t || "");
          if (!editing && r === rc.r1 && c === rc.c1) td.append(h("span", { class: "fh", "data-fh": "1" }));
          return td;
        })))));
  }
  const move = (dr, dc, extend) => {
    const f = { r: Math.max(0, Math.min(G.ROWS - 1, sel.f.r + dr)), c: Math.max(0, Math.min(G.COLS - 1, sel.f.c + dc)) };
    sel = { a: extend ? sel.a : f, f }; paint(); scrollIntoView();
  };
  const scrollIntoView = () => wrapper.querySelector("td.focus")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  function startEdit(text) { editing = { r: sel.f.r, c: sel.f.c, text }; sel = { a: sel.f, f: sel.f }; paint(); }
  function commit(value, dr, dc) {
    const { r, c } = editing; editing = null;
    const t = value.trim(), cur = G.getCell(cells(), r, c);
    if ((cur?.t || "") !== t) mutate((cs) => G.setCell(cs, r, c, t || cur?.k ? { t, ...(cur?.k ? { k: cur.k } : {}) } : null));
    sel = { a: { r, c }, f: { r, c } }; if (dr || dc) move(dr, dc, false); else paint();
    wrapper.focus({ preventScroll: true });
  }

  // ---------- ban phim ----------
  const onKey = (e) => {
    if (editing || !wrapper.contains(document.activeElement) && document.activeElement !== wrapper) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); e.shiftKey ? redoStep() : undoStep(); }
      else if (k === "y") { e.preventDefault(); redoStep(); }
      else if (k === "a") { e.preventDefault(); sel = { a: { r: 0, c: 0 }, f: { r: G.ROWS - 1, c: G.COLS - 1 } }; paint(); }
      return;   // copy/cut/paste xu ly o su kien rieng
    }
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[e.key]) { e.preventDefault(); move(...arrows[e.key], e.shiftKey); }
    else if (e.key === "Tab") { e.preventDefault(); move(0, e.shiftKey ? -1 : 1, false); }
    else if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); startEdit(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); const rc = R(); mutate((cs) => G.clearRect(cs, rc)); }
    else if (e.key.length === 1 && !e.altKey) { e.preventDefault(); startEdit(e.key); }
  };
  const copyRect = (e, cut) => {
    if (editing || !wrapper.contains(document.activeElement) && document.activeElement !== wrapper) return;
    e.preventDefault();
    const rc = R(), m = G.matrixOf(cells(), rc), text = G.toTSV(m.map((row) => row.map((x) => x?.t || "")));
    clip = { text, m }; e.clipboardData.setData("text/plain", text);
    if (cut) mutate((cs) => G.clearRect(cs, rc));
  };
  const onPaste = (e) => {
    if (editing || !wrapper.contains(document.activeElement) && document.activeElement !== wrapper) return;
    const text = e.clipboardData.getData("text/plain"); if (!text) return;
    e.preventDefault();
    const m = clip && clip.text === text ? clip.m : G.textMatrix(G.parseTSV(text));
    const rc = R(), r0 = rc.r0, c0 = rc.c0;
    // Dan 1 o vao vung chon lon: lap lai cho ca vung (nhu Google Sheets).
    const single = m.length === 1 && m[0].length === 1 && (rc.r1 > rc.r0 || rc.c1 > rc.c0);
    mutate((cs) => single ? G.fillRect(G.setCell(cs, r0, c0, m[0][0]), { r0, r1: r0, c0, c1: c0 }, rc) : G.pasteMatrix(cs, r0, c0, m));
    const h2 = Math.min(G.ROWS - 1, r0 + (single ? rc.r1 - r0 : m.length - 1)), w2 = Math.min(G.COLS - 1, c0 + (single ? rc.c1 - c0 : Math.max(...m.map((x) => x.length)) - 1));
    sel = { a: { r: r0, c: c0 }, f: { r: h2, c: w2 } }; paint();
  };
  const onCopy = (e) => copyRect(e, false), onCut = (e) => copyRect(e, true);
  document.addEventListener("keydown", onKey); document.addEventListener("copy", onCopy); document.addEventListener("cut", onCut); document.addEventListener("paste", onPaste);

  // ---------- chuot ----------
  const cellAt = (el) => { const td = el.closest?.("td.cell"); return td ? { r: Number(td.dataset.r), c: Number(td.dataset.c) } : null; };
  table.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (e.target.dataset.fh) { e.preventDefault(); fill = { src: R(), dst: null }; wrapper.focus({ preventScroll: true }); return; }
    const p = cellAt(e.target); if (!p || editing) return;
    e.preventDefault(); sel = { a: e.shiftKey ? sel.a : p, f: p }; drag = true; paint(); wrapper.focus({ preventScroll: true });
  });
  table.addEventListener("mouseover", (e) => {
    const p = cellAt(e.target); if (!p) return;
    if (fill) { const dst = G.fillTarget(fill.src, p.r, p.c); if (JSON.stringify(dst) !== JSON.stringify(fill.dst)) { fill.dst = dst; paint(); } }
    else if (drag && (p.r !== sel.f.r || p.c !== sel.f.c)) { sel = { a: sel.a, f: p }; paint(); }
  });
  table.addEventListener("dblclick", (e) => { const p = cellAt(e.target); if (p && !editing) { sel = { a: p, f: p }; startEdit(); } });
  const onUp = () => {
    if (fill) { const { src, dst } = fill; fill = null; if (dst) { mutate((cs) => G.fillRect(cs, src, dst)); const u = G.unionRect(src, dst); sel = { a: { r: u.r0, c: u.c0 }, f: { r: u.r1, c: u.c1 } }; } paint(); }
    drag = null;
  };
  document.addEventListener("mouseup", onUp);
  const onUnload = () => { for (const id of Object.keys(timers)) flush(id); };
  window.addEventListener("beforeunload", onUnload);

  cleanup = () => {
    document.removeEventListener("keydown", onKey); document.removeEventListener("copy", onCopy); document.removeEventListener("cut", onCut);
    document.removeEventListener("paste", onPaste); document.removeEventListener("mouseup", onUp); window.removeEventListener("beforeunload", onUnload);
    for (const id of Object.keys(timers)) flush(id);   // lưu xong sẽ tự hẹn đồng bộ (chạy tiếp cả khi đã rời trang)
    for (const id of Object.keys(syncTimers)) { clearTimeout(syncTimers[id]); syncNow(id); }
  };
  paint(); wrapper.focus({ preventScroll: true });
}
