// Trang app.html: đọc hồ sơ users/{uid} rồi mở cổng đúng vai trò (admin chuyển sang admin.html).
import { auth, db, onAuthStateChanged, doc, getDoc } from "./firebase.js";
import { showStartError } from "./appshell.js";
import { startTeacher } from "./teacher.js";
import { startStudent } from "./student.js";
import { startAgency } from "./agency.js";

const root = document.getElementById("app");
const PORTALS = { teacher: startTeacher, student: startStudent, agency: startAgency };

onAuthStateChanged(auth, async (user) => {
  if (!user) { location.href = "index.html"; return; }
  try {
    const profile = (await getDoc(doc(db, "users", user.uid))).data();
    if (profile?.role === "admin") { location.replace("admin.html"); return; }
    const start = PORTALS[profile?.role];
    if (!start) throw new Error("This account has no page yet. Ask the admin to check its role.");
    await start({ db, user, profile, root });
  } catch (e) { console.error(e); showStartError(root, e); }
});
