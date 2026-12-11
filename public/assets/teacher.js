// Teacher portal: Today, My schedule, Class reports (attendance + class photo + report), My students, My pay, Materials, News.
// Class report rules (report-rules.js): a class is paid only when its report is complete, and each student's next
// report opens only after the previous one is done.
import { normName, splitNames, slotsForName } from "./grid-core.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderGridView } from "./grid-view.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderMaterials } from "./materials-view.js";
import { computePayroll, monthRange, ratesFor, sessionPay } from "./payroll-core.js";
import { sessionStatus, attendancePill } from "./sessions-filter.js";
import { isCounted } from "./rc-core.js";
import { mountDossier, rcOf, refreshRc } from "./dossier.js";
import { rulesFrom, rulesApply, missingParts, MISSING_LABEL, needsPhoto, hasPhoto, lockOf, isComplete } from "./report-rules.js";
import { photoField, photoThumb, openPhoto } from "./proof.js";
import { materialsOfSession, snapshotOnSave, isFinished } from "./class-materials-core.js";
import { materialLinks, openClassMaterials } from "./class-materials.js";
import { hwLine, openAssign, renderTeacherHomework } from "./homework.js";
import { collection, getDocs, getDoc, doc, query, where, updateDoc } from "./firebase.js";
import { docs, rowsOf, soft, latestEnrollment, requireClaim, callApi } from "./data.js";
import { h, dm, dmy, iso, mondayOf, endTime, vnd, pill, toast, downloadText, csvCell, safeUrl, initials, dayName, shortDate } from "./dom.js";

const DSHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export async function startTeacher({ db, profile, root, user, onSignOut }) {
  // The teacher id comes from the token claim, because the Firestore rules read it from there too
  const claims = await requireClaim(user, "teacher", "teacherId"), tid = claims.teacherId;
  if (profile.teacherId && claims.teacherId !== profile.teacherId) throw new Error(`This account's teacher id does not match (${claims.teacherId} and ${profile.teacherId}). Ask the admin to create the account again.`);
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Loading your classes..."));
  const step = (name, p) => p.catch((e) => { throw Object.assign(new Error(`${name}: ${e.code || e.message} (teacher id ${tid})`), { code: e.code }); });
  const [sSnap, eSnap] = await Promise.all([step("students", getDocs(query(collection(db, "students"), where("teacherIds", "array-contains", tid)))), step("classes", getDocs(query(collection(db, "sessions"), where("teacherId", "==", tid))))]);
  // optional parts (errors are ignored): fixed grid, rates, materials, packages, evaluations, allowances, news
  const [schedDoc, teacherDoc, cfgSnap, matSnap, enrolls, evals, allowances, notices] = await Promise.all([soft(getDoc(doc(db, "schedule", tid)), null), soft(getDoc(doc(db, "teachers", tid)), null), soft(getDocs(collection(db, "config")), { docs: [] }),
    soft(getDocs(collection(db, "materials")), { docs: [] }), soft(docs(query(collection(db, "enrollments"), where("teacherId", "==", tid))), []), soft(docs(query(collection(db, "evaluations"), where("teacherId", "==", tid))), []),
    soft(docs(query(collection(db, "allowances"), where("teacherId", "==", tid))), []), soft(loadNotices(db, user.uid, "teacher"), { list: [], read: {} })]);
  // homework: question sets (with answers, teachers only), courses for the editor, handed-in sheets for the badge
  const [hwSets, courseRows, hwSubs] = await Promise.all([soft(docs(collection(db, "hw_sets")), []), soft(docs(collection(db, "courses")), []), soft(docs(query(collection(db, "hw_subs"), where("teacherId", "==", tid))), [])]);
  const courses = courseRows.map((c) => ({ id: c.id, name: c.name || c.id }));
  let hwToCheck = hwSubs.filter((x) => x.submittedAt && x.status !== "returned").length;
  const cells = schedDoc?.data?.()?.cells || {}, config = Object.fromEntries(cfgSnap.docs.map((d) => [d.id, d.data()])), me = { id: tid, name: teacherDoc?.data?.()?.name || profile.displayName || tid, ...(teacherDoc?.data?.() || {}) };
  const materials = rowsOf(matSnap), from = rulesFrom(config), rates = ratesFor(config, me);
  const students = Object.fromEntries(sSnap.docs.map((d) => [d.id, d.data()]));
  const sessions = rowsOf(eSnap);
  const courseOf = latestEnrollment(enrolls);
  const nameOf = (sc) => students[sc]?.fullName || sc, today = iso(new Date());
  let shell = null, prof = { scs: [], focus: null, back: "dashboard" };
  const openProfile = (scs, focus, back = shell.current || "dashboard") => { prof = { scs, focus, back }; shell.show("profile"); };
  // open one class in Class reports (used by Today, My schedule and the student report)
  let openId = null;
  const openReport = (id) => { const s = sessions.find((x) => x.id === id); if (s) { week = mondayOf(new Date(s.date + "T00:00:00")); openId = id; } shell.show("report"); };
  const ctx = { db, user, role: "teacher", teacherId: tid, library: materials, teachers: { [tid]: me.name }, students, sessions, courseOf, evaluations: evals, me, openReport, onChange: () => { refreshBadges(); } };
  // class materials: set by the admin or the teacher, shown on each class (old classes keep their own copy)
  const editMaterials = (sc, after) => openClassMaterials({ db, sc, student: students[sc] || {}, library: materials, teacherId: tid, by: tid, onSaved: () => { toast(`Class materials saved for ${nameOf(sc)}`); after?.(); } });
  const allowanceOf = (ym) => allowances.find((a) => a.ym === ym)?.amount || 0;
  // pay for a month: classes in the month, plus earlier classes whose late report was finished after payroll closed
  const payFor = (ym) => { const { from: a, to: b } = monthRange(ym); return sessions.filter((x) => (x.date >= a && x.date <= b) || (x.date < a && !x.locked && rulesApply(x, from) && isComplete(x))); };
  const sum = (ym) => computePayroll({ sessions: payFor(ym), teachers: [me], config, rulesFrom: from, monthFrom: monthRange(ym).from })[0] || { total: 0, present: 0, absent: 0, cancelled: 0, unreported: 0, incomplete: 0, late: 0, demo: 0, lines: [] };
  const link = (sc) => h("a", { class: "student-link", href: "#", onclick: (e) => { e.preventDefault(); openProfile([sc]); } }, nameOf(sc));
  const lockFor = (s) => lockOf(s, sessions, { from });
  // before the rules start date a report only needs attendance (old behaviour)
  const missOf = (s) => (rulesApply(s, from) ? missingParts(s) : (s.scs || []).some((sc) => !s.attendance?.[sc]) ? ["attendance"] : []), doneOf = (s) => missOf(s).length === 0;
  const todo = (s) => !s.locked && !lockFor(s) && missOf(s).length > 0 && (s.date < today || (s.date === today && !lockFor(s)));

  // report cycle per student: counted classes in the current RC, RCs with 10 classes and no evaluation
  function rcState() {
    const latest = {}, taught = {}, cnt = new Map();
    for (const x of sessions) for (const sc of x.scs || []) {
      if (!isCounted(x.attendance?.[sc])) continue;
      taught[sc] = (taught[sc] || 0) + 1; const key = x.date + (x.time || "");
      if (!latest[sc] || key > latest[sc].date + (latest[sc].time || "")) latest[sc] = x;
      const r = rcOf(x, sc); if (!r) continue; const k = sc + "|" + r.no, c = cnt.get(k) || { sc, no: r.no, n: 0, last: x }; c.n++; if (key > c.last.date + (c.last.time || "")) c.last = x; cnt.set(k, c);
    }
    const due = [...cnt.values()].filter((c) => c.n >= 10 && !evals.some((e) => e.sc === c.sc && e.rcNo === c.no)).sort((a, b) => nameOf(a.sc).localeCompare(nameOf(b.sc)) || a.no - b.no);
    const near = Object.keys(students).map((sc) => ({ sc, r: latest[sc] ? rcOf(latest[sc], sc) : null })).filter((x) => x.r && x.r.seq === 9 && !due.some((d) => d.sc === x.sc));
    return { latest, taught, due, near };
  }
  const pendingReports = () => sessions.filter(todo).length;
  function refreshBadges() { if (!shell) return; shell.setBadge("dashboard", rcState().due.length); shell.setBadge("report", pendingReports()); }

  // ---- Today ----
  function dashboardPage(el) {
    const ym = today.slice(0, 7), p = sum(ym), allow = allowanceOf(ym), rc = rcState();
    const todays = sessions.filter((x) => x.date === today).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    const done = todays.filter((x) => doneOf(x)).length, pend = pendingReports();
    const list = Object.keys(students).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const reminders = [...rc.due.map((d) => ({ ready: true, sc: d.sc, no: d.no, n: 10, last: d.last })), ...rc.near.map((x) => ({ ready: false, sc: x.sc, no: x.r.no, n: 9, last: rc.latest[x.sc] }))];
    const kpi = (label, val, sub) => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, label), h("div", { class: "kpi-value mono" }, val), h("div", { class: "kpi-sub" }, sub));
    el.replaceChildren(
      h("div", { class: "greeting-banner" }, h("div", {}, h("h2", {}, `Hello, ${me.name}`),
        h("p", { class: "note" }, `You have ${todays.length} ${todays.length === 1 ? "class" : "classes"} today`, rc.due.length ? `, and ${rc.due.length} ${rc.due.length === 1 ? "student needs" : "students need"} an end-of-cycle test.` : ".")),
        h("div", { class: "page-actions" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => shell.show("schedule") }, "My schedule"), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => shell.show("report") }, "Write class reports"))),
      h("div", { class: "kpi-strip", id: "tStats" }, kpi("My students", list.length, "Regular weekly classes"), kpi("Classes today", `${todays.length}`, `${done} of ${todays.length} reports done`),
        kpi("Reports to do", `${pend}`, "Not paid until the report is complete"), kpi(`Pay so far (${ym.slice(5)}/${ym.slice(0, 4)})`, vnd(p.total + allow), p.incomplete ? `${p.incomplete} ${p.incomplete === 1 ? "class waits" : "classes wait"} for a report` : allow ? `Includes bonus ${vnd(allow)}` : "Updates as you report classes")),
      h("section", { class: "block" }, h("div", { class: "block-head" }, h("h3", {}, "End-of-cycle tests"), h("span", { class: "note" }, "Shown when a student reaches class 9 or 10 of a 10-class cycle")),
        h("div", { class: "rc-alert-grid", id: "dueEvals" }, reminders.length ? reminders.map((r) => h("div", { class: "rc-alert-card" + (r.ready ? " urgent" : ""), "data-due": `${r.sc}_${r.no}` },
          h("div", {}, h("div", { class: "row" }, pill(`${r.n}/10`, r.ready ? "amber" : "indigo", "mono"), h("strong", {}, `${nameOf(r.sc)} · RC${r.no}`)),
            h("div", { class: "note" }, r.ready ? "10 classes done. Write the test scores and send them for approval." : "One class left in this cycle.")),
          h("button", { class: "btn btn-xs " + (r.ready ? "btn-primary" : "btn-secondary"), type: "button", onclick: () => openProfile([r.sc], r.last?.id) }, r.ready ? "Write test scores" : "Open report"))) : [h("div", { class: "card ok-card" }, "All finished cycles have their test scores.")])),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Today's classes (${dmy(today)})`)), pill(`${todays.length}`, "indigo", "mono")),
        todays.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Time", "Student", "Course", "Cycle", "Report", ""].map((t) => h("th", {}, t)))),
          h("tbody", {}, todays.map((x) => { const sc = x.scs[0], r = rcOf(x, sc) || (rc.latest[sc] ? rcOf(rc.latest[sc], sc) : null), lk = lockFor(x), miss = missOf(x);
            return h("tr", { "data-id": x.id }, h("td", { class: "mono" }, x.time ? `${x.time}–${endTime(x.time, x.minutes || 25)}` : "—"), h("td", {}, x.scs.map((s, i) => [i ? ", " : "", link(s)]), x.kind === "demo" ? [" ", pill("Trial", "amber")] : x.makeupOf ? [" ", pill("Make-up", "amber")] : null),
              h("td", {}, x.scs.map((s) => courseOf[s]?.courseId).filter(Boolean).join(", ")), h("td", {}, r ? pill(`RC${r.no} · ${r.seq}/10`, "indigo", "mono") : "—"),
              h("td", {}, !miss.length ? pill("Done", "emerald") : lk?.kind === "future" ? pill("After class", "slate") : lk ? pill("Locked", "slate") : pill("To do", "amber")),
              h("td", { style: "text-align:right" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-open-report": x.id, onclick: () => openReport(x.id) }, miss.length ? "Write report" : "View")));
          })))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "No classes today."))),
      h("section", { class: "block" }, h("div", { class: "block-head" }, h("h3", {}, `My students (${list.length})`)),
        list.length ? h("div", { class: "student-cards-grid", id: "studentCards" }, list.map((sc) => {
          const st = students[sc], r = rc.latest[sc] ? rcOf(rc.latest[sc], sc) : null, seq = r?.seq || 0, dueHere = rc.due.find((d) => d.sc === sc), slots = slotsForName({ [tid]: cells }, nameOf(sc));
          return h("div", { class: "stu-card", "data-sc": sc },
            h("div", { class: "stu-card-top" }, h("div", { class: "stu-initials" }, initials(nameOf(sc))), h("div", { style: "min-width:0;flex:1" }, link(sc), h("div", { class: "note ellipsis" }, `${sc}${courseOf[sc]?.courseId ? " · " + courseOf[sc].courseId : ""}`))),
            h("div", { class: "note spread" }, h("span", {}, "Weekly:"), h("strong", { class: "mono" }, slots.length ? slots.map((x) => `${DSHORT[x.day] || x.day} ${x.from}`).join(", ") : "—")),
            h("div", { class: "rc-progress-wrap" }, h("div", { class: "spread small" }, h("span", {}, r ? `Cycle RC${r.no}` : "No counted classes yet"), h("span", { class: "mono" }, `${seq}/10`)),
              h("div", { class: "rc-track" }, h("div", { class: "rc-fill" + (seq >= 10 ? " done" : seq >= 9 ? " near" : ""), style: `width:${Math.min(100, seq * 10)}%` })),
              h("div", { class: "note spread" }, h("span", {}, dueHere ? `Test due for RC${dueHere.no}` : `${rc.taught[sc] || 0} classes taught`), rc.latest[sc] ? h("span", {}, `Last ${dm(rc.latest[sc].date)}`) : null)),
            h("div", { class: "stu-card-actions" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-open": sc, onclick: () => openProfile([sc]) }, "Student report"),
              h("button", { class: "btn btn-soft btn-xs", type: "button", "data-mats": sc, title: (students[sc]?.classMaterials || []).map((m) => m.title).join(", ") || "No materials yet", onclick: () => editMaterials(sc) }, "Materials"),
              dueHere ? h("button", { class: "btn btn-amber btn-xs", type: "button", onclick: () => openProfile([sc], dueHere.last.id) }, "Write test scores") : safeUrl(st.meetLink) ? h("a", { class: "btn btn-soft btn-xs", href: st.meetLink, target: "_blank", rel: "noopener noreferrer" }, "Join class") : null));
        })) : h("p", { class: "note" }, "No students are assigned to you yet.")));
  }

  // ---- My schedule: week view from the created classes; or the fixed 30-minute grid the admin keeps ----
  let schedWeek = mondayOf(new Date()), schedMode = "week";
  function schedulePage(el) {
    const hint = h("p", { class: "note", id: "gridHint" }, "Vietnam time. Click a student's name to open their report. The admin keeps this grid; you can only view it.");
    const pick = (text) => {
      const byName = new Map(Object.keys(students).map((sc) => [normName(nameOf(sc)), sc])), scs = splitNames(text).map((n) => byName.get(normName(n))).filter(Boolean);
      if (!scs.length) { hint.textContent = `"${text}" is not in your student list. Ask the admin to check the name on the grid.`; hint.className = "msg err"; return; }
      hint.className = "note"; openProfile([...new Set(scs)]);
    };
    const nav = (d) => { schedWeek = new Date(schedWeek); schedWeek.setDate(schedWeek.getDate() + d); paint(); };
    const label = h("strong", { class: "mono", id: "schedLabel" });
    const seg = (mode, text, id) => h("button", { type: "button", id, class: "seg-btn" + (schedMode === mode ? " on" : ""), onclick: () => { schedMode = mode; schedulePage(el); } }, text);
    const body = h("div", {});
    const state = (x) => { if (x.kind === "demo" || x.makeupOf) return "makeup"; if (doneOf(x)) return "done"; if (x.date < today || (x.date === today && !lockFor(x))) return "missing"; return "next"; };
    function paint() {
      if (schedMode === "fixed") { body.replaceChildren(h("div", { class: "card" }, h("div", { class: "grid-caption" }, hint, h("span", { class: "mono" }, "Fixed grid · 30 min")), h("div", { class: "card-body" }, renderGridView(cells, { h, onPick: pick })))); return; }
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(schedWeek); d.setDate(d.getDate() + i); return iso(d); });
      label.textContent = `${shortDate(days[0])} – ${shortDate(days[6])}, ${days[6].slice(0, 4)}`;
      const inWeek = sessions.filter((x) => x.date >= days[0] && x.date <= days[6]);
      const times = [...new Set(inWeek.map((x) => x.time || "—"))].sort();
      const card = (x) => { const sc = x.scs[0], r = rcOf(x, sc);
        return h("button", { type: "button", class: "slot-card st-" + state(x), "data-slot": x.id, title: x.scs.map(nameOf).join(", "), onclick: () => openReport(x.id) },
          h("div", { class: "sc-name" }, h("i", { class: "dot" }), x.scs.map(nameOf).join(", ")),
          h("div", { class: "sc-sub" }, [x.kind === "demo" ? "Trial" : x.makeupOf ? "Make-up" : r ? `RC${r.no} ${r.seq}/10` : attendancePill(sessionStatus(x))[0], `${x.minutes || 25} min`].join(" · "))); };
      body.replaceChildren(h("div", { class: "card" },
        inWeek.length ? h("div", { class: "week-grid-wrap" }, h("table", { class: "week-grid", id: "weekGrid" },
          h("thead", {}, h("tr", {}, h("th", { class: "time" }, ""), days.map((d, i) => h("th", { class: d === today ? "today" : "" }, `${DSHORT[i]} `, h("span", { class: "mono" }, dm(d)))))),
          h("tbody", {}, times.map((t) => h("tr", {}, h("td", { class: "time" }, t), days.map((d) => h("td", { class: "slot" + (d === today ? " today" : "") }, inWeek.filter((x) => x.date === d && (x.time || "—") === t).map(card))))))))
          : h("div", { class: "card-body empty" }, h("p", { class: "note" }, "No classes this week yet. See the ", h("button", { type: "button", class: "linkbtn", onclick: () => { schedMode = "fixed"; schedulePage(el); } }, "fixed grid"), " the admin keeps."))),
        h("p", { class: "note" }, "Only times with classes are shown. Click a class to open its report."));
    }
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" },
      schedMode === "week" ? h("div", { class: "week-nav" }, h("button", { type: "button", "aria-label": "Previous week", onclick: () => nav(-7) }, "‹"), label, h("button", { type: "button", "aria-label": "Next week", onclick: () => nav(7) }, "›")) : null,
      h("div", { class: "seg", role: "group", "aria-label": "View" }, seg("week", "Week", "viewWeek"), seg("fixed", "30-min grid", "viewFixed"))),
      h("div", { class: "legend-row" }, [["done", "Report done"], ["missing", "Report or photo missing"], ["next", "Coming up"], ["makeup", "Make-up or trial (not counted)"]].map(([k, l]) => h("span", { class: "st-" + k }, h("i", { class: "dot" }), l)))), body);
    paint();
  }

  // ---- Class reports ----
  const q = new URLSearchParams(location.search).get("week");
  let week = /^\d{4}-\d{2}-\d{2}$/.test(q || "") ? mondayOf(new Date(Number(q.slice(0, 4)), Number(q.slice(5, 7)) - 1, Number(q.slice(8)))) : mondayOf(new Date());
  let tab = "all";
  function reportPage(el) {
    const box = h("div", { class: "rep-list", id: "weeklyReports" }), fsearch = h("input", { type: "search", id: "tSearch", class: "input-control", placeholder: "Search students", oninput: () => paint() });
    const label = h("strong", { id: "weekLabel", class: "mono" }), chips = h("div", { class: "chips", id: "repChips" }), summary = h("span", { class: "note", id: "paySummary" });
    const nav = (d) => { week = new Date(week); week.setDate(week.getDate() + d); openId = null; paint(); };
    const bar = h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, h("div", { class: "week-nav" }, h("button", { id: "prevWeek", type: "button", "aria-label": "Previous week", onclick: () => nav(-7) }, "‹"), label,
      h("button", { id: "nextWeek", type: "button", "aria-label": "Next week", onclick: () => nav(7) }, "›")), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => { week = mondayOf(new Date()); paint(); } }, "This week"), fsearch));
    const payOf = (s) => {
      const p = sessionPay(s, rates, from), lk = lockFor(s);
      if (p.status === "Cancelled") return ["No pay", "muted"];
      if (lk?.kind === "future") return ["—", "muted"];
      if (p.missing || (!p.status && rulesApply(s, from))) return ["Not paid", "bad"];
      if (!p.status) return ["—", "muted"];
      return [p.amount.toLocaleString("en-US"), "good"];
    };
    // one row per class; clicking opens the editor (attendance, class photo, three report boxes)
    const row = (s) => {
      const r = rcOf(s, s.scs[0]), open = openId === s.id, lk = lockFor(s), miss = missOf(s), st = sessionStatus(s), [att, attKind] = attendancePill(st), [pay, payKind] = payOf(s);
      const photoCell = lk ? h("span", { class: "note" }, lk.kind === "future" ? "After class" : "Locked") : !needsPhoto(s) ? h("span", { class: "note" }, st === "Cancelled" ? "Not needed" : "—")
        : hasPhoto(s) ? photoThumb(user, s, { onClick: (e) => { e.stopPropagation(); openPhoto(user, s, { names: Object.fromEntries(s.scs.map((x) => [x, nameOf(x)])) }); } }) : pill("No photo", "rose");
      const head = h("button", { type: "button", class: "rep-head", "aria-expanded": String(open), onclick: () => { openId = open ? null : s.id; paint(); } },
        h("span", { class: "rep-date" }, h("b", {}, `${dayName(s.date)} ${s.date.slice(8)}`), h("span", { class: "mono note" }, s.time ? `${s.time}–${endTime(s.time, s.minutes || 25)}` : "—")),
        h("span", { class: "rep-who" }, h("b", {}, s.scs.map(nameOf).join(", ")), h("span", { class: "note" }, [s.scs.length > 1 ? `Group (${s.scs.length})` : courseOf[s.scs[0]]?.courseId, `${s.minutes || 25} min`, s.kind === "demo" ? "Trial" : s.makeupOf ? "Make-up" : null].filter(Boolean).join(" · "))),
        h("span", { class: "rep-rc" }, r ? [h("span", { class: "rc-track" }, h("span", { class: "rc-fill", style: `width:${Math.min(100, r.seq * 10)}%` })), h("span", { class: "note" }, `RC${r.no} · ${r.seq}/10`)] : h("span", { class: "note" }, "—")),
        h("span", { class: "rep-att" }, lk ? pill("Locked", "slate") : pill(att, attKind)), h("span", { class: "rep-photo" }, photoCell), h("span", { class: "rep-pay pay-" + payKind }, pay), h("span", { class: "chev", "aria-hidden": "true" }, open ? "▴" : "▾"));
      const wrap = h("div", { class: "rep-row" + (open ? " open" : "") + (lk ? " locked" : "") + (!miss.length ? " done" : ""), "data-id": s.id, "data-state": lk ? "locked" : miss.length ? "todo" : "done" }, head);
      if (open) wrap.append(lk ? lockedPanel(s, lk) : editor(s));
      return wrap;
    };
    const lockedPanel = (s, lk) => h("div", { class: "rep-body rep-locked", "data-locked": s.id },
      h("span", {}, lk.kind === "future" ? `This report opens when the class starts (${dmy(s.date)} ${s.time || ""}).` : `This report opens after you finish ${lk.prev.scs.map(nameOf).join(", ")}, ${dayName(lk.prev.date)} ${dm(lk.prev.date)}.`),
      lk.kind === "previous" ? h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-go-prev": lk.prev.id, onclick: () => openReport(lk.prev.id) }, "Open that report") : null);
    function editor(s) {
      const readOnly = !!s.locked, msg = h("span", { class: "note", role: "status" }), att = { ...(s.attendance || {}) };
      const segFor = (sc) => h("div", { class: "seg att-seg", role: "group", "aria-label": `Attendance ${nameOf(sc)}`, "data-att-sc": sc }, [["Present", "Present"], ["Absent", "Absent"], ["Cancelled", "Cancelled"]].map(([v, l]) =>
        h("button", { type: "button", class: "seg-btn" + (att[sc] === v ? " on" : ""), "data-att": v, disabled: readOnly, onclick: (e) => { att[sc] = v; for (const b of e.currentTarget.parentNode.children) b.classList.toggle("on", b === e.currentTarget); check(); } }, l)));
      const inp = (key, label, ph) => h("label", { class: "fld" }, h("span", {}, label), h("input", { type: "text", class: "input-control", "data-f": key, value: s[key] || "", placeholder: ph, disabled: readOnly, oninput: () => check() }));
      const comment = h("textarea", { class: "input-control", "data-f": "feedback", rows: "4", placeholder: "What went well, what to practise next", disabled: readOnly, oninput: () => check() }, s.feedback || "");
      const rule = h("span", { class: "note" });
      const photo = photoField({ user, session: s, disabled: readOnly, onSaved: () => { check(); refreshBadges(); } });
      // the links this class uses; after a change only this box is redrawn, so typed text stays
      const matBox = h("div", { "data-class-mats": s.id }), paintMats = () => matBox.replaceChildren(materialLinks(materialsOfSession(s, students), { empty: "No materials yet." }) || "");
      paintMats();
      const hwBox = h("div", {}), paintHw = () => hwBox.replaceChildren(hwLine(s, { onAssign: s.locked ? null : () => openAssign({ db, session: s, sets: hwSets, teacherId: tid, courses, names: s.scs.map(nameOf).join(", "), onSaved: (hw) => { s.hw = hw; paintHw(); } }) }));
      paintHw();
      const save = h("button", { type: "button", class: "btn btn-primary", "data-save": s.id, disabled: readOnly }, "Save & next class");
      const draft = s.scs.length === 1 && !readOnly ? h("button", { type: "button", class: "linkbtn", "data-ai-draft": s.id, onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; msg.className = "note"; msg.textContent = "Writing a draft...";
        try { const out = await callApi(user, "/api/reports/draft-comment", { sessionId: s.id }); comment.value = out.draft; msg.textContent = "This is a draft. Read it, change it, then save."; check(); }
        catch (err) { msg.className = "msg err"; msg.textContent = "No draft: " + err.message; }
        b.disabled = false; } }, "Write a draft for me") : null;
      const body = h("div", { class: "rep-body" },
        h("div", { class: "rep-left" }, h("div", { class: "fld-label" }, "Attendance"), s.scs.map((sc) => s.scs.length > 1 ? h("div", { class: "att-line" }, h("span", { class: "note" }, nameOf(sc)), segFor(sc)) : segFor(sc)),
          h("div", { class: "fld-label" }, "Class photo ", rule), photo,
          h("div", { class: "fld-label", style: "margin-top:12px" }, "Class materials"),
          matBox,
          h("div", { class: "class-mat-box" }, s.scs.map((sc) => h("button", { type: "button", class: "linkbtn", "data-edit-mats": sc, onclick: () => editMaterials(sc, paintMats) },
            `${isFinished(s) ? "Change for next classes" : "Change materials"}${s.scs.length > 1 ? ` (${nameOf(sc)})` : ""}`))),
          h("div", { class: "fld-label", style: "margin-top:12px" }, "Homework"), hwBox),
        h("div", { class: "rep-right" }, h("div", { class: "fld-row" }, inp("topic", "Progress (book / topic)", "e.g. Oxford Discovery 1"), inp("lesson", "What we studied", "Lesson, new words, grammar")),
          h("label", { class: "fld" }, h("span", { class: "spread" }, h("span", {}, "How the student did"), draft), comment),
          h("div", { class: "rep-actions" }, msg, h("button", { type: "button", class: "btn btn-secondary", onclick: () => openProfile(s.scs, s.id) }, "Open student report"), save)));
      const read = () => { const d = { attendance: att }; for (const f of ["topic", "lesson"]) d[f] = body.querySelector(`[data-f=${f}]`).value.trim(); d.feedback = comment.value.trim(); return d; };
      function check() {
        const d = read(), probe = { ...s, ...d }, need = needsPhoto(probe), miss = rulesApply(s, from) ? missingParts(probe) : (s.scs.some((sc) => !d.attendance[sc]) ? ["attendance"] : []);
        rule.textContent = need ? (rulesApply(s, from) ? "· required" : "· recommended") : Object.values(d.attendance).every((x) => x === "Cancelled") && s.scs.every((sc) => d.attendance[sc]) ? "· not needed" : "· required for Present or Absent";
        if (readOnly) { msg.className = "note"; msg.textContent = "Payroll for this class is closed."; save.disabled = true; return miss; }
        save.disabled = miss.length > 0;
        if (!msg.textContent || !/draft/i.test(msg.textContent)) { msg.className = miss.length ? "note warn" : "note good"; msg.textContent = miss.length ? `Still needed: ${miss.map((m) => MISSING_LABEL[m]).join(", ")}.` : "Ready to save."; }
        return miss;
      }
      save.onclick = async () => {
        if (check().length) return;
        save.disabled = true; msg.className = "note"; msg.textContent = "Saving...";
        const data = { ...read(), reportedAt: Date.now(), materials: snapshotOnSave(s, students) };
        try {
          await updateDoc(doc(db, "sessions", s.id), data); Object.assign(s, data); toast(`Saved: ${s.scs.map(nameOf).join(", ")}, ${dm(s.date)}`);
          refreshRc(user, s).then(() => { refreshBadges(); });
          const key = (x) => x.date + (x.time || ""), open = sessions.filter((x) => x.id !== s.id && !x.locked && !lockFor(x) && missOf(x).length && x.date <= today).sort((a, b) => key(a).localeCompare(key(b)));
          const next = open.find((x) => key(x) > key(s)) || open[0];
          openId = next?.id || null; if (next) week = mondayOf(new Date(next.date + "T00:00:00"));
          refreshBadges(); paint();
        } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); save.disabled = false; }
      };
      queueMicrotask(check);
      return body;
    }
    function paint() {
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(week); d.setDate(d.getDate() + i); return iso(d); }), fq = normName(fsearch.value);
      const inWeek = sessions.filter((s) => s.date >= days[0] && s.date <= days[6]);
      const kind = (s) => { const lk = lockFor(s), miss = missOf(s); return { todo: !lk && miss.length > 0 && !s.locked, photo: needsPhoto(s) && !hasPhoto(s) && rulesApply(s, from), done: !miss.length }; };
      const count = (k) => (k === "all" ? inWeek.length : inWeek.filter((s) => kind(s)[k]).length);
      chips.replaceChildren(...[["all", "All"], ["todo", "To do"], ["photo", "No photo"], ["done", "Done"]].map(([k, l]) => h("button", { type: "button", class: "chip" + (tab === k ? " on" : ""), "data-chip": k, onclick: () => { tab = k; paint(); } }, l, " ", h("span", { class: "count" }, String(count(k))))));
      const shown = inWeek.filter((s) => (!fq || normName(s.scs.map(nameOf).join(" ") + " " + s.scs.join(" ")).includes(fq)) && (tab === "all" || kind(s)[tab])).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
      label.textContent = `${shortDate(days[0])} – ${shortDate(days[6])}, ${days[6].slice(0, 4)}`;
      const paid = inWeek.reduce((a, s) => a + sessionPay(s, rates, from).amount, 0), waiting = inWeek.filter((s) => sessionPay(s, rates, from).missing).length;
      summary.replaceChildren(...["Paid this week: ", h("b", {}, vnd(paid)), ...(waiting ? [" · ", h("span", { class: "bad" }, `${waiting} ${waiting === 1 ? "class waits" : "classes wait"} for a report`)] : [])]);
      box.replaceChildren(...(shown.length ? [h("div", { class: "rep-cols", "aria-hidden": "true" }, ["Date", "Student", "Cycle", "Attendance", "Photo", "Pay", ""].map((t) => h("span", {}, t))), ...shown.map(row)]
        : [h("div", { class: "card empty" }, h("p", { class: "note" }, inWeek.length ? "No classes match this filter." : "No classes this week."))]));
      if (openId) box.querySelector(`[data-id="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: "nearest" });
    }
    ctx.onChange = () => { refreshBadges(); if (el.classList.contains("active")) paint(); };
    el.replaceChildren(bar, h("div", { class: "toolbar-row" }, chips, summary), box,
      h("p", { class: "note" }, `A class is paid only when its report is complete: attendance, a class photo (Present or Absent) and the three report boxes. Each student's next report opens after the previous one is done. Rules apply to classes from ${dmy(from)}.`));
    paint();
  }

  // ---- My pay ----
  function payrollPage(el) {
    const mon = h("input", { type: "month", id: "payMonth", class: "input-control", value: today.slice(0, 7), onchange: () => paint() }), out = h("div", {}), status = h("span", {});
    let cur = null;
    const lineStatus = (l) => l.missing?.length ? `Report missing (${l.missing.map((m) => MISSING_LABEL[m]).join(", ")})` : (l.demo ? "Trial · " : "") + attendancePill(l.status)[0];
    function paint() {
      const ym = mon.value || today.slice(0, 7), p = sum(ym), allow = allowanceOf(ym), locked = p.lines.length > 0 && p.lines.every((l) => l.locked); cur = { ym, p, allow };
      status.replaceChildren(pill(locked ? "Closed by admin" : "Estimate · admin closes at month end", locked ? "emerald" : "amber"));
      const kpi = (label, val, sub) => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, label), h("div", { class: "kpi-value mono" }, val), h("div", { class: "kpi-sub" }, sub));
      out.replaceChildren(h("div", { class: "kpi-strip", id: "payStats" }, kpi("Paid classes", `${p.present + p.absent - p.incomplete}`, `${p.present} present, ${p.absent} absent${p.demo ? `, ${p.demo} trial` : ""}`),
        kpi("Waiting for a report", `${p.incomplete}`, p.incomplete ? "Finish these reports to get paid" : "Nothing waiting"), kpi("Rate per class", `${rates.r25} / ${rates.r50} / ${rates.r100}`, `25 / 50 / 100 min (absent ${rates.a25} / ${rates.a50} / ${rates.a100})`),
        kpi("Total so far", vnd(p.total + allow), allow ? `Includes bonus ${vnd(allow)}` : "Before tax")),
        h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Classes in ${ym.slice(5)}/${ym.slice(0, 4)}`), h("p", { class: "card-subtitle", id: "payHint" }, "Pay period: day 1 to the last day of the month. A late report finished after payroll closes is paid next month.")), h("span", { class: "mono strong" }, vnd(p.total + allow))),
          p.lines.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Date", "Time", "Student", "Min", "Status", "Pay"].map((t, i) => h("th", { class: i === 5 ? "right" : "" }, t)))),
            h("tbody", {}, p.lines.map((l) => h("tr", { "data-id": l.id, class: l.missing?.length ? "row-warn" : "" }, h("td", {}, dmy(l.date), l.late ? [" ", pill("Late report", "amber")] : null), h("td", {}, l.time), h("td", {}, l.scs.map(nameOf).join(", ")), h("td", {}, l.minutes),
              h("td", {}, l.missing?.length ? h("button", { type: "button", class: "linkbtn bad", onclick: () => openReport(l.id) }, lineStatus(l)) : lineStatus(l), l.locked ? [" ", h("span", { class: "tag" }, "Closed")] : null), h("td", { class: "right mono" }, l.amount.toLocaleString("en-US"))))),
            h("tfoot", {}, allow ? h("tr", {}, h("td", { colspan: "5" }, "Bonus"), h("td", { class: "right mono" }, allow.toLocaleString("en-US"))) : null, h("tr", {}, h("td", { colspan: "5" }, h("strong", {}, "Total")), h("td", { class: "right mono" }, h("strong", {}, (p.total + allow).toLocaleString("en-US"))))))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "No classes this month."))));
    }
    const csv = () => downloadText(`pay-${cur.ym}.csv`, [["Date", "Time", "Student", "Minutes", "Status", "Pay"].map(csvCell).join(",")].concat(cur.p.lines.map((l) => [l.date, l.time, l.scs.map(nameOf).join("+"), l.minutes, lineStatus(l), l.amount].map(csvCell).join(",")), [["", "", "", "", "Bonus", cur.allow], ["", "", "", "", "Total", cur.p.total + cur.allow]].map((r) => r.map(csvCell).join(","))).join("\n"));
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, mon, status), h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: csv }, "Download CSV")), out); paint();
  }

  // ---- Student report (opened from Today, My schedule, Class reports) ----
  function profilePage(el) {
    if (!prof.scs.length) { el.replaceChildren(h("p", { class: "note" }, "Choose a student on Today or My students."), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => shell.show("dashboard") }, "Back to Today")); return; }
    const back = prof.back === "profile" ? "dashboard" : prof.back;
    mountDossier(ctx, prof.scs, el, { head: true, focusId: prof.focus, closeLabel: "← Back", onClose: () => shell.show(back) });
  }
  function studentsPage(el) {
    const list = Object.keys(students).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (!list.length) { el.replaceChildren(h("p", { class: "note" }, "No students are assigned to you yet.")); return; }
    const sel = h("select", { class: "input-control", id: "myStudentPick", onchange: () => mountDossier(ctx, [sel.value], box, { head: true }) }, list.map((sc) => h("option", { value: sc }, `${nameOf(sc)} (${sc})`)));
    const box = h("div", {});
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, h("span", { class: "note" }, "Student"), sel)), box);
    mountDossier(ctx, [list[0]], box, { head: true });
  }

  const myCourses = [...new Set(Object.keys(students).map((sc) => courseOf[sc]?.courseId).filter(Boolean))];
  shell = mountAppShell({
    root, brandSub: "Teacher", theme: "blue", identity: { portal: "Teacher", name: me.name, sub: myCourses.slice(0, 2).join(" & ") || "Teacher", who: "Teacher" }, onSignOut, initial: q ? "report" : "dashboard",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("report") }, "Class reports")],
    groups: [{ label: "", items: [
      { key: "dashboard", label: "Today", title: "Today", icon: "grid", refresh: true, render: (el) => dashboardPage(el) },
      { key: "schedule", label: "My schedule", title: "My schedule", icon: "calendar", refresh: true, render: (el) => schedulePage(el) },
      { key: "report", label: "Class reports", title: "Class reports", icon: "check", refresh: true, render: (el) => reportPage(el) },
      { key: "students", label: "My students", title: "My students", icon: "users", refresh: true, render: (el) => studentsPage(el) },
      { key: "profile", label: "Student report", title: "Student report", hidden: true, navAs: () => (prof.back === "profile" ? "dashboard" : prof.back), refresh: true, render: (el) => profilePage(el) },
      { key: "payroll", label: "My pay", title: "My pay", icon: "dollar", refresh: true, render: (el) => payrollPage(el) },
      { key: "homework", label: "Homework", title: "Homework", icon: "pen", badgeKind: "amber", refresh: true, render: async (el) => { const api = await renderTeacherHomework(el, { db, user, teacherId: tid, nameOf, courses, sets: hwSets, onChange: () => { hwToCheck = api.toCheck(); shell.setBadge("homework", hwToCheck); } }); hwToCheck = api.toCheck(); shell.setBadge("homework", hwToCheck); } },
      { key: "materials", label: "Materials", title: "Teaching materials", icon: "book", render: (el) => renderMaterials(el, materials) },
      { key: "notices", label: "News", title: "News", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "teacher", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  refreshBadges(); shell.setBadge("notices", unreadOf(notices)); shell.setBadge("homework", hwToCheck);
  return shell;
}
