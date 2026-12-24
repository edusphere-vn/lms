// Kết nối Firebase và là nơi DUY NHẤT nạp Firebase SDK (đổi phiên bản SDK chỉ cần sửa ở đây).
// firebaseConfig là thông tin công khai của app web (không phải bí mật).
// Bảo mật thật nằm ở Firestore Rules và Firebase Auth.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore, connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

export { onAuthStateChanged, signOut, signInWithEmailAndPassword, updatePassword, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
export { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, where, limit, onSnapshot, arrayRemove, arrayUnion } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCx1I_fvLTpsPQbGroGsg9lipPmIF0ohBQ",
  authDomain: "esvn-lms.firebaseapp.com",
  projectId: "esvn-lms",
  storageBucket: "esvn-lms.firebasestorage.app",
  messagingSenderId: "540105149873",
  appId: "1:540105149873:web:0cc8633d559e16891ec190",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Chạy trên localhost thì dùng Firebase emulator (kiểm thử), trừ khi đặt sessionStorage.live = "1".
const onLocalhost = ["localhost", "127.0.0.1"].includes(location.hostname);
if (onLocalhost && sessionStorage.getItem("live") !== "1") {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

// Địa chỉ Cloudflare Worker (worker/). Đổi nếu tên worker hoặc tài khoản Cloudflare khác.
export const API_BASE = "https://edusphere-lms-api.eduspherevn.workers.dev";

// Người dùng đăng nhập bằng tên đăng nhập; Firebase Auth cần email nên ta
// đổi tên thành email nội bộ (không gửi email thật đến địa chỉ này).
export const AUTH_DOMAIN = "lms.edusphere.vn";
export const usernameToEmail = (u) => `${u.trim().toLowerCase()}@${AUTH_DOMAIN}`;
