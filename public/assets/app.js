// Trang app.html: đọc hồ sơ users/{uid} rồi mở cổng đúng vai trò (admin chuyển sang admin.html).
import { auth, db, onAuthStateChanged, signOut, doc, getDoc } from "./firebase.js";
import { h } from "./dom.js";
import { startTeacher } from "./teacher.js";
import { startStudent } from "./student.js";
import { startAgency } from "./agency.js";

const root = document.getElementById("app"), onSignOut = () => signOut(auth);
const fail = (text) => root.replaceChildren(h("p", { class: "msg err", style: "margin:24px" }, text), h("button", { class: "btn btn-secondary", id: "out", onclick: onSignOut }, "Sign out"));
// Lỗi của cổng giáo viên đã kèm tên phần và mã lỗi trong message; hai cổng còn lại hiện mã lỗi Firestore nếu có.
const PORTALS = {
  teacher: [startTeacher, (e) => "Could not load your classes: " + e.message],
  student: [startStudent, (e) => "Could not load the report: " + (e.code || e.message)],
  agency: [startAgency, (e) => "Could not load the report: " + (e.code || e.message)],
};

onAuthStateChanged(auth, async (user) => {
  if (!user) { location.href = "index.html"; return; }
  const profile = (await getDoc(doc(db, "users", user.uid))).data();
  if (profile?.role === "admin") { location.replace("admin.html"); return; }
  const portal = PORTALS[profile?.role];
  if (!portal || (profile.role === "teacher" && !profile.teacherId)) { fail(`There is no page for the ${profile?.role || "this"} role yet.`); return; }
  const [start, errorText] = portal;
  try { await start({ db, user, profile, root, onSignOut }); } catch (e) { fail(errorText(e)); }
});
