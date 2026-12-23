// The signed-in person's own account: check and change the password (first sign-in page and the "Password" button in every portal).
import { auth, db, doc, updateDoc, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "./firebase.js";
import { h, dialogEl, formDialog, toast } from "./dom.js";

export const MIN_PASSWORD = 8;
export function passwordProblem(next, again) {
  if (next.length < MIN_PASSWORD) return `The new password needs at least ${MIN_PASSWORD} characters.`;
  return next === again ? "" : "The two passwords do not match.";
}
export async function changePassword(current, next) {
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, next);
  await updateDoc(doc(db, "users", user.uid), { mustChangePassword: false });
}
const WRONG = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"];
// Firebase error -> one sentence the person can act on
export function authErrorText(err, wrong) {
  if (WRONG.includes(err.code)) return wrong;
  if (err.code === "auth/too-many-requests") return "Too many tries. Wait a few minutes, then try again.";
  if (err.code === "auth/network-request-failed" || err.code === "unavailable") return "No connection to the server. Check your internet and try again.";
  if (err.code === "auth/user-disabled") return "This account is turned off. Please contact the admin.";
  return "Something went wrong (" + (err.code || err.message) + "). Try again.";
}

export function openPasswordDialog() {
  const input = (id, auto) => h("input", { id, type: "password", autocomplete: auto, required: true });
  const cur = input("pwCurrent", "current-password"), next = input("pwNext", "new-password"), again = input("pwAgain", "new-password");
  formDialog(dialogEl("passwordDialog"), {
    title: "Change password", submitText: "Change password",
    fields: [["Current password", cur], [`New password (at least ${MIN_PASSWORD} characters)`, next], ["New password again", again]],
    errorText: (err) => authErrorText(err, "The current password is not right."),
    onSubmit: async () => {
      const problem = passwordProblem(next.value, again.value); if (problem) return problem;
      await changePassword(cur.value, next.value); toast("Password changed"); return "";
    },
  });
}
