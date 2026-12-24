import { auth, db, usernameToEmail, signInWithEmailAndPassword, onAuthStateChanged, signOut, doc, getDoc } from "./firebase.js";
import { changePassword, passwordProblem, authErrorText } from "./account.js";

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ["login", "change"]) $(s).hidden = s !== id; };
let busy = false;   // the sign-in form is working
const say = (id, msg) => { $(id).textContent = msg || ""; };

async function afterLogin(user) {
  const profile = (await getDoc(doc(db, "users", user.uid))).data();
  if (!profile) { await signOut(auth); show("login"); say("loginMsg", "This account has no access yet. Please contact the admin."); return; }
  if (profile.mustChangePassword) { show("change"); return; }
  location.href = profile.role === "admin" ? "admin.html" : "app.html";
}
// Runs a form's action with its button off, so a second click does nothing while the first is working.
const onSubmit = (id, msgId, wrong, action) => $(id).addEventListener("submit", async (e) => {
  e.preventDefault(); say(msgId, "");
  const btn = $(id).querySelector("button[type=submit]"), label = btn.textContent; btn.disabled = true; btn.textContent = "Please wait...";
  try { await action(); } catch (err) { say(msgId, authErrorText(err, wrong)); }
  btn.disabled = false; btn.textContent = label;
});

$("showPassword").addEventListener("click", (e) => {
  const on = $("password").type === "password"; $("password").type = on ? "text" : "password";
  e.currentTarget.textContent = on ? "Hide" : "Show"; e.currentTarget.setAttribute("aria-pressed", String(on));
});
onSubmit("loginForm", "loginMsg", "Wrong username or password.", async () => {
  busy = true;
  await afterLogin((await signInWithEmailAndPassword(auth, usernameToEmail($("username").value), $("password").value)).user);
});
onSubmit("changeForm", "changeMsg", "Could not confirm your password. Reload the page and sign in again.", async () => {
  const problem = passwordProblem($("newPassword").value, $("newPassword2").value);
  if (problem) { say("changeMsg", problem); return; }
  await changePassword($("password").value, $("newPassword").value);
  await afterLogin(auth.currentUser);
});

// Someone who is still signed in goes straight to their page. A first sign-in that was not finished starts again,
// because changing the password needs the temporary one.
const stop = onAuthStateChanged(auth, async (user) => {
  stop(); if (!user || busy) return;
  try { const profile = (await getDoc(doc(db, "users", user.uid))).data(); if (profile && !profile.mustChangePassword && !busy) await afterLogin(user); } catch { /* the sign-in form stays */ }
});
