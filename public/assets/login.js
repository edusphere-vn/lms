import { auth, db, usernameToEmail, signInWithEmailAndPassword, updatePassword, signOut, EmailAuthProvider, reauthenticateWithCredential, doc, getDoc, updateDoc } from "./firebase.js";

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ["login", "change"]) $(s).hidden = s !== id; };
const say = (id, msg) => { $(id).textContent = msg || ""; };

const HOME = { admin: "admin.html", teacher: "app.html#teacher", student: "app.html#student", agency: "app.html#agency" };

async function afterLogin(user) {
  const snap = await getDoc(doc(db, "users", user.uid));
  const profile = snap.exists() ? snap.data() : null;
  if (!profile) { await signOut(auth); show("login"); say("loginMsg", "This account has no access yet. Please contact the admin."); return; }
  if (profile.mustChangePassword) { show("change"); return; }
  location.href = HOME[profile.role] || "app.html";
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault(); say("loginMsg", "");
  try {
    const cred = await signInWithEmailAndPassword(auth, usernameToEmail($("username").value), $("password").value);
    await afterLogin(cred.user);
  } catch (err) {
    say("loginMsg", "Wrong username or password.");
  }
});

$("changeForm").addEventListener("submit", async (e) => {
  e.preventDefault(); say("changeMsg", "");
  const a = $("newPassword").value, b = $("newPassword2").value;
  if (a.length < 8) return say("changeMsg", "The new password needs at least 8 characters.");
  if (a !== b) return say("changeMsg", "The two passwords do not match.");
  try {
    const user = auth.currentUser;
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, $("password").value));
    await updatePassword(user, a);
    await updateDoc(doc(db, "users", user.uid), { mustChangePassword: false });
    await afterLogin(user);
  } catch (err) {
    say("changeMsg", "Could not change the password. Sign in again and try again.");
  }
});

