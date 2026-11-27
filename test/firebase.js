import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  browserPopupRedirectResolver, browserSessionPersistence, GoogleAuthProvider,
  initializeAuth, onAuthStateChanged, signInWithPopup, signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  collection, doc, getDocsFromServer, getFirestore, runTransaction, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyCld0lpKHsQ2UqoDB1zJU447Q5vT0sx_b0",
  authDomain: "dyatlovkirill-fb26f.firebaseapp.com",
  projectId: "dyatlovkirill-fb26f",
  storageBucket: "dyatlovkirill-fb26f.firebasestorage.app",
  messagingSenderId: "431874440528",
  appId: "1:431874440528:web:62b1fc1ef7eef5fba54055",
});
const auth = initializeAuth(app, {
  persistence: browserSessionPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

export const watchAccount = (listener, onError) => onAuthStateChanged(auth, listener, onError);
export const enter = () => signInWithPopup(auth, provider);
export const leave = () => signOut(auth);

function notes(uid) {
  return collection(db, "testNotebooks", uid, "notes");
}

export async function loadNotes(uid) {
  const snapshot = await getDocsFromServer(notes(uid));
  return snapshot.docs.map((entry) => {
    const { title, body, revision, updatedAt } = entry.data();
    return { id: entry.id, title, body, revision, updatedAt: updatedAt.toMillis() };
  });
}

export function commitNote(uid, change) {
  const notebook = notes(uid);
  const target = doc(notebook, change.id);
  return runTransaction(db, async (transaction) => {
    const current = await transaction.get(target);
    const revision = current.exists() ? current.get("revision") : null;

    if (change.deleted) {
      if (revision === null) return "saved";
      if (!change.bases.includes(revision)) return "delete-conflict";
      transaction.delete(target);
      return "saved";
    }

    if (revision === change.revision) return "saved";
    const fields = {
      title: change.title,
      body: change.body,
      revision: change.revision,
      updatedAt: serverTimestamp(),
    };
    if (change.bases.includes(revision)) {
      transaction.set(target, fields);
      return "saved";
    }

    // The change ID also identifies its conflict copy so retries reuse the same document.
    const copy = doc(notebook, change.revision);
    if (!(await transaction.get(copy)).exists()) transaction.set(copy, fields);
    return "copy";
  });
}
