/**
 * The only file that talks to Firebase. It is loaded when someone opens sign-in or is already signed in,
 * so people who never sign in download none of it.
 */
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getAuth, GithubAuthProvider, GoogleAuthProvider,
  onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc } from 'firebase/firestore/lite';
import { config, EMULATOR } from './config';
import type { RemoteDoc } from './sync';

const app = initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);
if (EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
auth.useDeviceLanguage();

export interface AccountUser { uid: string; email: string; name: string; providers: string[] }
const describe = (u: User): AccountUser => ({ uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', providers: u.providerData.map((p) => p.providerId) });

export const watchUser = (then: (u: AccountUser | null) => void) => onAuthStateChanged(auth, (u) => then(u ? describe(u) : null));

function provider(id: 'google' | 'github') {
  if (id === 'github') return new GithubAuthProvider();
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' }); // on a shared computer, always ask who
  return google;
}

// Called straight from the click: a pop-up opened later than that is blocked by the browser.
export const signInPopup = (id: 'google' | 'github') => signInWithPopup(auth, provider(id));
export const signInEmail = (email: string, password: string) => signInWithEmailAndPassword(auth, email, password);
export const signUpEmail = (email: string, password: string) => createUserWithEmailAndPassword(auth, email, password);
export const resetPassword = (email: string) => sendPasswordResetEmail(auth, email);
export const signOutUser = () => signOut(auth);

/** Deleting an account needs a fresh sign-in first. */
export async function confirmIdentity(password?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('signed out');
  const ids = user.providerData.map((p) => p.providerId);
  if (password !== undefined) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? '', password));
  else await reauthenticateWithPopup(user, provider(ids.includes('google.com') ? 'google' : 'github'));
}
export async function deleteCurrentUser(): Promise<void> {
  if (auth.currentUser) await deleteUser(auth.currentUser);
}

/** The profile picture of one account: a small image kept as text in its own database record. */
export function pictureStore(uid: string) {
  const at = doc(db, 'users', uid, 'profile', 'main');
  return {
    async get(): Promise<unknown> { return (await getDoc(at)).data()?.photo; },
    set: (photo: string) => setDoc(at, { photo, updatedAt: Date.now() }),
    remove: () => deleteDoc(at),
  };
}

/** The saved rockets of one account. The database rules let nobody else near them. */
export function rocketStore(uid: string) {
  const all = () => collection(db, 'users', uid, 'rockets');
  return {
    async list(): Promise<RemoteDoc[]> {
      const snap = await getDocs(all());
      return snap.docs.map((d) => {
        const v = d.data();
        return { id: d.id, updatedAt: Number(v.updatedAt) || 0, deleted: v.deleted === true, data: typeof v.data === 'string' ? v.data : '' };
      });
    },
    put: ({ id, ...body }: RemoteDoc) => setDoc(doc(all(), id), body),
    async removeAll(): Promise<void> {
      const snap = await getDocs(all());
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    },
  };
}
