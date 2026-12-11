// Hồ sơ lớp của một học viên (theo mẫu file báo cáo gốc), dùng chung cho giáo viên, admin, học viên và agency:
// General (thông tin, bảng cấp độ, bảng quy đổi, điểm danh), RC1..RCn (các buổi học + EVALUATION cuối RC), Buổi mới.
// Quyền theo vai trò (ctx.role): teacher/admin nhập được buổi học và đánh giá, admin duyệt đánh giá, student/agency chỉ xem phần đã duyệt.
import { doc, updateDoc, setDoc, collection, getDocs } from "./firebase.js";
import { callApi } from "./data.js";
import { isCounted } from "./rc-core.js";
import { pkgLabel } from "./package-core.js";
import { RUBRICS } from "./defaults.js";
import { CEFR_CRITERION_RANGES, EVAL_STATUS, evalSpec, computeResult, validateScores, makeEvaluation, evalId, kindOf, totalOf, levelOf } from "./eval-core.js";

import { h, dmy, dm, endTime, byTime, todayIso, safeUrl } from "./dom.js";
import { evaluationView } from "./eval-view.js";
import { renderProgress } from "./perf-chart.js";
import { missingParts } from "./report-rules.js";
import { materialsOfSession, snapshotOnSave, itemsFor } from "./class-materials-core.js";
import { materialLinks, openClassMaterials } from "./class-materials.js";
export const STATUSES = [["", "Not marked"], ["Present", "Present"], ["Absent", "Absent"], ["Cancelled", "Cancelled (make-up later)"]];
export const STATUS_LABEL = { Present: ["Present", "ok"], Absent: ["Absent", "warn"], Cancelled: ["Cancelled", "bad"], "": ["Not marked", "info"] };
export const rcOf = (s, sc) => s.rc?.[sc] || (s.scs?.[0] === sc && s.rcNo ? { no: s.rcNo, seq: s.rcSeq } : null);

// Nhờ Worker tính lại số RC sau khi lưu (giáo viên không đọc được buổi của giáo viên khác). Lỗi thì bỏ qua.
export async function refreshRc(user, s) {
  if (!user) return false;
  try { const j = await callApi(user, "/api/sessions/recompute-rc", { sessionId: s.id }); s.rc = j.rc; s.rcNo = j.rcNo; s.rcSeq = j.rcSeq; return true; } catch { return false; }
}

// short = the narrow Student's Level table ("Pending" in place of "Waiting for approval", full text on hover)
const badge = (st, short) => { const [l, c] = EVAL_STATUS[st] || [st || "—", "info"]; return h("span", { class: "badge " + c, "data-evstatus": st, title: l }, short && st === "Submitted" ? "Pending" : l); };

// ctx: { db, user, role, students, sessions, courseOf, evaluations, teachers: {id: name}, teacherId, onChange }
export function openDossier(ctx, scs, focusId) {
  let dlg = document.getElementById("dossier");
  if (!dlg) { dlg = h("dialog", { id: "dossier", class: "dossier" }); document.body.append(dlg); dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); }
  run(dlg, ctx, scs, { focusId, head: true, onClose: () => dlg.close() });
  if (!dlg.open) dlg.showModal();
}
export function mountDossier(ctx, scs, container, opts = {}) {
  const root = h("div", { class: "dossier-inline", id: "dossierInline" });
  container.replaceChildren(root);
  run(root, ctx, scs, { head: false, ...opts });
}

function run(root, ctx, scs, { focusId, head, onClose, closeLabel = "Close", only = null }) {
  const { db, user, role, students, sessions, courseOf, evaluations } = ctx;
  const canEditSessions = role === "teacher" || role === "admin", canEval = canEditSessions, canApprove = role === "admin";
  const tname = (id) => ctx.teachers?.[id] || "";
  let sc = scs[0], tab = null, editNo = null;
  const mine = () => sessions.filter((s) => (s.scs || []).includes(sc));
  const counted = () => mine().filter((s) => isCounted(s.attendance?.[sc])).sort(byTime);
  const pending = () => mine().filter((s) => !isCounted(s.attendance?.[sc])).sort(byTime);
  const evs = () => evaluations.filter((e) => e.sc === sc);
  const evOf = (no) => evs().find((e) => e.rcNo === no);
  const rcNos = () => [...new Set([...counted().map((s) => rcOf(s, sc)?.no), ...evs().map((e) => e.rcNo)].filter((n) => n > 0))].sort((a, b) => a - b);
  const spec = () => evalSpec(courseOf[sc]?.courseId);
  const rerender = (focus) => render(focus);
  const sig = () => rcNos().join(",") + "|" + pending().length;   // đổi khi buổi vừa lưu chuyển sang RC khác hoặc rời khỏi danh sách chờ

  // ---------- buổi học ----------
  function sessionView(s) {
    const r = rcOf(s, sc), st = STATUS_LABEL[s.attendance?.[sc] || ""];
    return h("article", { class: "session ro", "data-id": s.id },
      h("header", {}, h("strong", {}, `${dmy(s.date)}${s.time ? " · " + s.time + "-" + endTime(s.time, s.minutes || 25) : ""}`), h("span", { class: "note" }, `${s.minutes || 25} min`),
        r ? h("span", { class: "tag rc" }, `RC${r.no} · class ${r.seq}`) : null, tname(s.teacherId) ? h("span", { class: "note" }, tname(s.teacherId)) : null, h("span", { class: "badge " + st[1], style: "margin-left:auto" }, st[0])),
      s.topic ? h("div", { class: "fv" }, h("span", { class: "k" }, "Progress"), h("p", {}, s.topic)) : null,
      s.lesson ? h("div", { class: "fv" }, h("span", { class: "k" }, "What we studied"), h("p", {}, s.lesson)) : null,
      s.feedback ? h("div", { class: "fv" }, h("span", { class: "k" }, "How the student did"), h("p", {}, s.feedback)) : null,
      matsOf(s));
  }
  // links of this class: its saved copy, or the current class materials if the class is not done yet
  const matsOf = (s) => { const l = materialsOfSession(s, students); return l.length ? h("div", { class: "fv", "data-session-mats": s.id }, h("span", { class: "k" }, "Materials"), materialLinks(l)) : null; };
  function sessionForm(s) {
    const locked = !!s.locked, msg = h("span", { class: "note" }, s.reportedAt ? `Saved ${new Date(s.reportedAt).toLocaleString("en-GB")}` : ""), r = rcOf(s, sc);
    const sel = h("select", { "data-sc": sc, disabled: locked }, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === (s.attendance?.[sc] || "") }, l)));
    const field = (label, key, ph) => h("div", { class: "fld" }, h("label", {}, label), h("textarea", { "data-f": key, rows: "3", placeholder: ph, disabled: locked }, s[key] || ""));
    const el = h("article", { class: "session" + (s.reportedAt ? " done" : ""), "data-id": s.id },
      h("header", {}, h("strong", {}, `${dmy(s.date)}${s.time ? " · " + s.time + "-" + endTime(s.time, s.minutes || 25) : ""}`), h("span", { class: "note" }, `${s.minutes || 25} min`),
        r ? h("span", { class: "tag rc" }, `RC${r.no} · class ${r.seq}`) : null, s.kind === "demo" ? h("span", { class: "tag" }, "Demo") : null, s.makeupOf ? h("span", { class: "tag" }, "Make-up") : null, locked ? h("span", { class: "tag" }, "Payroll closed") : null,
        role === "admin" && tname(s.teacherId) ? h("span", { class: "note" }, tname(s.teacherId)) : null, h("span", { style: "margin-left:auto" }, sel)),
      field("Progress (book / topic)", "topic", "e.g. Oxford Discovery 1"), field("What we studied", "lesson", "Lesson, new words, grammar"), field("How the student did", "feedback", "What went well, what to practise next"), matsOf(s),
      h("div", { class: "row" }, msg, h("button", { class: "p", disabled: locked, onclick: async (e) => {
        e.target.disabled = true; msg.className = "note"; msg.textContent = "Saving..."; const before = sig();
        const data = { attendance: { ...(s.attendance || {}), [sc]: sel.value }, reportedAt: Date.now(), materials: snapshotOnSave(s, students) };
        for (const f of ["topic", "lesson", "feedback"]) data[f] = el.querySelector(`[data-f=${f}]`).value.trim();
        try {
          await updateDoc(doc(db, "sessions", s.id), data); Object.assign(s, data);
          msg.textContent = `Saved ${new Date(data.reportedAt).toLocaleString("en-GB")}`; el.classList.add("done");
          ctx.onChange?.(s);
          if (sig() !== before) { tab = null; rerender(s.id); }   // buổi vừa chuyển tab: vẽ lại ngay
          const after = sig(), refreshed = await refreshRc(user, s);
          // Worker tính lại RC xong mới vẽ lại nếu số RC đổi, trừ khi người dùng đã gõ dở form đánh giá (tránh mất chữ)
          if (refreshed && sig() !== after && !root.querySelector("[data-eval-form].dirty")) { tab = null; rerender(s.id); ctx.onChange?.(s); }
        } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); }
        e.target.disabled = false; } }, "Save")));
    return el;
  }
  const sessionCard = (s) => {
    if (role === "admin") return sessionForm(s);
    const v = sessionView(s);
    if (role === "teacher" && ctx.openReport) v.querySelector("header").append(h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-open-report": s.id, onclick: () => ctx.openReport(s.id) }, missingParts(s).length ? "Write report" : "Edit in Class reports"));
    return v;
  };

  // ---------- EVALUATION cuối mỗi RC ----------
  function rubricHint(sp) {
    if (sp.ielts) return h("details", { class: "rubric" }, h("summary", {}, "Band to CEFR table"), h("div", { class: "wrap" }, h("table", {}, h("tbody", {}, [["CEFR", ...Object.values(RUBRICS).filter((r) => r.scale === "IELTS_BAND").map((r) => r.level)], ["Band", ...Object.values(RUBRICS).filter((r) => r.scale === "IELTS_BAND").map((r) => r.ielts)]].map((row) => h("tr", {}, row.map((c) => h("td", {}, c))))))));
    return h("details", { class: "rubric" }, h("summary", {}, "Skill score (/20) to CEFR table"), h("div", { class: "wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["CEFR", "Each skill", "Total /100"].map((t) => h("th", {}, t)))),
      h("tbody", {}, CEFR_CRITERION_RANGES.map(([lv, a, b]) => h("tr", {}, h("td", {}, lv), h("td", {}, `${a} – ${b}`), h("td", {}, `${RUBRICS["CEFR100_" + lv].min} – ${RUBRICS["CEFR100_" + lv].max}`)))))));
  }
  function evalReadonly(ev, no) { return evaluationView(ev, no, spec(), canEval ? badge(ev.status) : null); }
  function evalForm(no) {
    const ev = evOf(no), sp = spec(), st = students[sc] || {}, cols = sp.criteria;
    const inp = (k) => h("input", { type: "number", "data-score": k, min: 0, max: sp.max, step: sp.step, inputmode: "decimal", value: ev?.scores?.[k] ?? "" });
    const date = h("input", { type: "date", "data-f": "evDate", value: ev?.date || todayIso() });
    const band = sp.ielts ? h("input", { type: "number", "data-f": "band", min: 0, max: 9, step: 0.5, value: ev ? totalOf(ev, sp) ?? "" : "" }) : null;
    let bandTouched = !!ev && sp.ielts && ev.total != null && computeResult(sp, ev.scores || {}).total !== ev.total;
    const result = h("div", { class: "evresult" }), msg = h("span", { class: "msg", role: "status" });
    const read = () => Object.fromEntries(cols.map((k) => [k, form.querySelector(`[data-score="${CSS.escape(k)}"]`)?.value ?? ""]));
    const update = () => {
      const r = computeResult(sp, read());
      if (band && !bandTouched && r.total != null) band.value = r.total;
      const tot = band ? (band.value === "" ? null : Number(band.value)) : r.total;
      result.replaceChildren(h("span", {}, sp.ielts ? "Band Score: " : "Total: "), h("strong", {}, tot == null ? "—" : sp.ielts ? tot : `${tot}/${sp.totalMax}`), h("span", {}, " · Level: "), h("strong", {}, tot == null ? "—" : levelOf(sp.scale, tot) || "—"));
    };
    const cmt = (k, label) => h("div", { class: "fld" }, h("label", {}, label || k), h("textarea", { "data-comment": k, rows: "3", placeholder: k === "General Review" ? "Overall comment and what to practise next" : `Comment on ${k}` }, ev?.comments?.[k] || ""));
    const form = h("section", { class: "evaluation edit", "data-eval-form": no },
      h("div", { class: "evhead" }, h("h4", {}, `EVALUATION · ${kindOf(no)}`), ev ? badge(ev.status) : h("span", { class: "badge info" }, "Not entered")),
      h("div", { class: "evgrid" }, h("div", { class: "fld" }, h("label", {}, "Date"), date),
        cols.map((k) => h("div", { class: "fld" }, h("label", {}, `${k} (${sp.max})`), inp(k))),
        band ? h("div", { class: "fld" }, h("label", {}, "Band Score"), band) : null),
      result, rubricHint(sp),
      cols.map((k) => cmt(k)), cmt("General Review", "General Review"),
      h("div", { class: "row" }, msg, ...buttons()));
    form.addEventListener("input", () => form.classList.add("dirty"));
    for (const el of form.querySelectorAll("[data-score]")) el.addEventListener("input", update);
    band?.addEventListener("input", () => { bandTouched = true; update(); });
    queueMicrotask(update);
    function buttons() {
      const go = (status, label, cls = "s") => h("button", { type: "button", class: cls, "data-evsave": status, onclick: (e) => save(status, e.target) }, label);
      if (canApprove) return [go(ev?.status === "Approved" ? "Approved" : "Draft", ev?.status === "Approved" ? "Save changes" : "Save draft"), ev?.status === "Approved" ? go("Submitted", "Take back approval") : go("Approved", "Approve & publish", "p")];
      return [go("Draft", "Save draft"), go("Submitted", "Send for approval", "p")];
    }
    async function save(status, btn) {
      const scores = read(), errs = validateScores(sp, scores);
      msg.className = "msg err";
      if (!date.value) { msg.textContent = "Choose the test date."; return; }
      if (errs.length) { msg.textContent = errs[0]; return; }
      if (status !== "Draft" && (sp.criteria.length ? sp.criteria.some((k) => scores[k] === "") : !band?.value)) { msg.textContent = "Enter every skill score first."; return; }
      const comments = {}; for (const t of form.querySelectorAll("[data-comment]")) comments[t.dataset.comment] = t.value;
      const lastT = [...mine()].sort(byTime).reverse().find((s) => s.teacherId)?.teacherId;
      const data = makeEvaluation({ sc, no, spec: sp, date: date.value, scores, band: band?.value, comments, teacherId: ev?.teacherId || (role === "teacher" ? ctx.teacherId : lastT) || "", agencyId: st.agencyId || courseOf[sc]?.agencyId || ev?.agencyId || "", status });
      for (const b of form.querySelectorAll("button")) b.disabled = true; msg.className = "msg"; msg.textContent = "Saving...";
      try {
        await setDoc(doc(db, "evaluations", evalId(sc, no)), data);
        const i = evaluations.findIndex((e) => e.sc === sc && e.rcNo === no), rec = { id: evalId(sc, no), ...data };
        if (i >= 0) evaluations[i] = rec; else evaluations.push(rec);
        ctx.onChange?.(); editNo = null; render(); flash(`Test scores saved (${EVAL_STATUS[status][0]})`);
      } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); for (const b of form.querySelectorAll("button")) b.disabled = false; }
    }
    return form;
  }
  function flash(text) { const m = root.querySelector("[data-flash]"); if (m) { m.textContent = text; m.hidden = false; setTimeout(() => { m.hidden = true; }, 4000); } }
  function evalBlock(no) {
    const ev = evOf(no);
    if (canEval && (!ev || canApprove || ev.status !== "Approved")) return evalForm(no);
    if (ev) return evalReadonly(ev, no);
    return h("p", { class: "note", "data-eval-empty": no }, "Test scores appear here after the teacher enters them and the centre approves them.");
  }

  // ---------- General ----------
  function levelTable() {
    const sp = spec(), nos = [0, 1, 2, 3, 4, 5, ...evs().map((e) => e.rcNo).filter((n) => n > 5)].filter((n, i, a) => a.indexOf(n) === i).sort((a, b) => a - b);
    return h("div", { class: "wrap" }, h("table", { class: "evtable", id: "levelTable" }, h("thead", {}, h("tr", {}, ["Test", "Date", ...sp.criteria, sp.ielts ? "Band Score" : "Total", "Level", canEval ? "" : null].filter((t) => t !== null).map((t) => h("th", {}, t)))),
      h("tbody", {}, nos.map((no) => { const ev = evOf(no), tot = ev ? totalOf(ev, sp) : null;
        return h("tr", { "data-remark": kindOf(no) }, h("th", { scope: "row" }, kindOf(no), ev && canEval ? badge(ev.status, true) : null), h("td", {}, ev ? dmy(ev.date) : ""), sp.criteria.map((k) => h("td", {}, ev?.scores?.[k] ?? "")), h("td", { class: "lv-total" }, tot ?? ""), h("td", {}, ev ? ev.level || levelOf(sp.scale, tot) : h("span", { class: "note" }, "—")),
          canEval ? h("td", { class: "lv-act" }, h("button", { type: "button", class: "s", "data-evedit": no, disabled: ev?.status === "Approved" && !canApprove, onclick: () => { if (no > 0 && rcNos().includes(no)) { tab = "rc" + no; } else { editNo = no; } render(); } }, ev ? "Edit" : "Enter")) : null); }))));
  }
  function comparison() {
    const rows = Object.values(RUBRICS).filter((r) => r.scale === "CEFR100");
    return h("div", { class: "wrap" }, h("table", { class: "evtable" }, h("tbody", {}, [["CEFR", ...rows.map((r) => r.level)], ["SCORE", ...rows.map((r) => (r.max === 100 ? `${r.min} – 100` : `${r.min} – ${r.max}`))], ["IELTS Band", ...rows.map((r) => r.ielts)]].map((row, i) => h("tr", {}, row.map((c, j) => h(j === 0 || i === 0 ? "th" : "td", {}, c)))))));
  }
  function attendanceGrid() {
    const all = counted(), groups = new Map();
    for (const s of all) { const r = rcOf(s, sc); const no = r?.no || 0; if (!groups.has(no)) groups.set(no, []); groups.get(no).push({ s, seq: r?.seq || groups.get(no).length + 1 }); }
    if (!all.length) return h("p", { class: "note" }, "No classes marked yet.");
    return h("div", { id: "attendance" }, [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([no, list]) => h("div", { class: "attblock" }, h("div", { class: "note" }, no ? `RC${no}` : "No cycle yet"),
      h("div", { class: "attgrid" }, Array.from({ length: Math.max(10, ...list.map((x) => x.seq)) }, (_, i) => { const x = list.find((y) => y.seq === i + 1);
        return x ? h("button", { type: "button", class: "attcell " + (x.s.attendance[sc] === "Absent" ? "warn" : "ok"), title: STATUS_LABEL[x.s.attendance[sc]]?.[0] || "", onclick: () => { tab = "rc" + (no || ""); render(x.s.id); } }, h("b", {}, i + 1), h("span", {}, dm(x.s.date)), h("em", {}, x.s.attendance[sc] === "Absent" ? "ABSENT" : "PRESENT"))
          : h("div", { class: "attcell empty" }, h("b", {}, i + 1)); })))));
  }
  // Mục tiêu học tập (admin nhập ở form học viên) và ghi chú của giáo viên (giáo viên và admin sửa được, học viên và agency chỉ xem)
  function goalsAndNotes(st) {
    const canNote = role === "teacher" || role === "admin";
    const msg = h("span", { class: "note", id: "noteMsg" }), ta = h("textarea", { id: "teacherNotes", rows: "3", placeholder: "Notes about the student: strengths, what to watch, how they learn best..." }, st.teacherNotes || "");
    const save = h("button", { type: "button", class: "p", id: "noteSave", onclick: async (e) => {
      e.target.disabled = true; msg.className = "note"; msg.textContent = "Saving...";
      try { await updateDoc(doc(db, "students", sc), { teacherNotes: ta.value.trim() }); st.teacherNotes = ta.value.trim(); msg.textContent = "Notes saved."; }
      catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); }
      e.target.disabled = false; } }, "Save notes");
    return h("div", { class: "pillrow", style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:14px;align-items:start" },
      h("div", { class: "kv", id: "goalBox", style: "display:block" }, h("span", { class: "k" }, "Learning goal"), h("p", { style: "margin:4px 0 0;font-weight:700" }, st.targetScore || "No goal set yet"), st.objectives ? h("p", { class: "note", style: "white-space:pre-wrap;margin:6px 0 0" }, st.objectives) : null),
      h("div", { class: "dossier-note-box", id: "noteBox" }, h("span", { class: "k", style: "font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-secondary)" }, "Teacher's notes"),
        canNote ? [ta, h("div", { class: "row", style: "margin-top:8px" }, msg, save)] : h("p", { id: "noteRead", style: "white-space:pre-wrap;margin:6px 0 0" }, st.teacherNotes || "No notes yet.")));
  }
  // Class materials: shown to everyone who opens the report; the admin and the student's teacher can change them
  function classMaterials(st) {
    const tid = role === "teacher" ? ctx.teacherId : "", list = itemsFor(st, tid), canEdit = role === "admin" || role === "teacher";
    const edit = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      let library = ctx.library;
      if (!library) { try { library = (await getDocs(collection(db, "materials"))).docs.map((d) => ({ id: d.id, ...d.data() })); ctx.library = library; } catch { library = []; } }
      b.disabled = false;
      openClassMaterials({ db, sc, student: st, library, teacherId: tid, teacherNames: ctx.teachers || {}, by: tid || "admin", onSaved: () => { render(); ctx.onChange?.(); } });
    };
    return h("div", { class: "kv", id: "classMatBox", style: "display:block;margin-top:12px" },
      h("div", { class: "spread" }, h("span", { class: "k" }, "Class materials"), canEdit ? h("button", { type: "button", class: "linkbtn", id: "classMatEdit", onclick: edit }, list.length ? "Change" : "Add materials") : null),
      h("div", { style: "margin-top:6px" }, materialLinks(list, { empty: canEdit ? "No materials yet. New classes will show the links you add here." : "No materials yet." })));
  }
  function general() {
    const enr = courseOf[sc], st = students[sc] || {}, tn = [...new Set(mine().map((s) => tname(s.teacherId)).filter(Boolean))].join(", ");
    return h("div", {},
      h("div", { class: "kv" }, [["Student", st.fullName || sc], ["Student code", sc], ["Course", enr?.courseId || "—"], ["Package", enr && (enr.startDate || enr.endDate) ? `${dmy(enr.startDate) || "?"} - ${dmy(enr.endDate) || "?"}${" (" + pkgLabel(enr.status) + ")"}` : "—"], tn ? ["Teacher", tn] : null,
        ["Class link", safeUrl(st.meetLink) ? h("a", { href: st.meetLink, target: "_blank", rel: "noopener noreferrer" }, "Join class") : "—"]].filter(Boolean).map(([k, v]) => h("div", {}, h("span", { class: "k" }, k), h("span", {}, v)))),
      // Student's Level table on one side, the score line graph on the other (stacked on narrow screens)
      h("div", { class: "level-progress" },
        h("div", { class: "lp-box lp-table" }, h("h4", {}, "Student's Level"), levelTable()),
        h("div", { class: "lp-box lp-chart" }, renderProgress(evs().filter((e) => e.status === "Approved" || !e.status), spec()))),
      editNo != null ? evalForm(editNo) : null,
      goalsAndNotes(st), classMaterials(st),
      h("h4", {}, "Comparison Table"), comparison(),
      h("h4", {}, `Attendance (${counted().length} counted classes)`), attendanceGrid());
  }
  function rcTab(no) {
    const list = counted().filter((s) => rcOf(s, sc)?.no === no);
    return h("div", {}, h("p", { class: "note" }, `RC${no}: ${list.length}/10 classes (Present and Absent count, Cancelled does not).`),
      list.length ? list.map(sessionCard) : h("p", { class: "note" }, "No classes in this cycle yet."), evalBlock(no));
  }
  function pendingTab() {
    const list = pending();
    return h("div", {}, h("p", { class: "note" }, "Classes not marked yet, coming up, or cancelled. A class moves into its cycle once it is marked Present or Absent."), list.length ? list.map(sessionCard) : h("p", { class: "note" }, "Nothing waiting."));
  }

  function render(focus) {
    const nos = rcNos(), pend = pending(), cnt = counted().length, st = students[sc] || {}, enr = courseOf[sc];
    const want = focus ? mine().find((s) => s.id === focus) : null;
    if (!canEditSessions && tab === "new") tab = null;
    if (!tab) tab = want ? (isCounted(want.attendance?.[sc]) ? "rc" + rcOf(want, sc)?.no : "new") : !canEditSessions ? "general" : pend.length ? "new" : nos.length ? "rc" + nos[nos.length - 1] : "general";
    if (!canEditSessions && tab === "new") tab = "general";
    if (tab !== "general" && tab !== "new" && !nos.includes(Number(tab.slice(2)))) tab = "general";
    const tabs = [["general", "General"], ...nos.map((n) => ["rc" + n, "RC" + n]), canEditSessions ? ["new", `Other classes${pend.length ? " (" + pend.length + ")" : ""}`] : null].filter(Boolean);
    if (only) tab = only;
    const body = tab === "general" ? general() : tab === "new" ? pendingTab() : rcTab(Number(tab.slice(2)));
    root.replaceChildren(...[
      head ? h("div", { class: "dhead" }, h("div", { class: "avatar" }, (st.fullName || sc).trim().charAt(0).toUpperCase()),
        h("div", { style: "flex:1;min-width:0" }, h("h3", { style: "margin:0" }, st.fullName || sc), h("div", { class: "note" }, `${sc}${enr?.courseId ? " · " + enr.courseId : ""} · ${cnt} classes taken`)),
        scs.length > 1 ? h("select", { id: "dossierPick", style: "width:auto", onchange: (e) => { sc = e.target.value; tab = null; editNo = null; render(); } }, scs.map((x) => h("option", { value: x, selected: x === sc }, students[x]?.fullName || x))) : null,
        onClose ? h("button", { type: "button", class: "s", id: "dossierClose", onclick: onClose }, closeLabel) : null) : null,
      only ? null : h("div", { class: "dtabs" }, tabs.map(([k, l]) => h("button", { type: "button", "data-dtab": k, "aria-current": String(k === tab), onclick: () => { tab = k; editNo = null; render(); } }, l))),
      h("div", { class: "dbody", id: "dossierBody" }, h("div", { class: "msg ok", "data-flash": "", hidden: true, role: "status" }), body)].filter(Boolean));
    if (focus) root.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "center" });
  }
  render(focusId);
}
