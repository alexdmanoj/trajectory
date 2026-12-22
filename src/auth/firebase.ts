/**
 * The only file that talks to Firebase. It is loaded when someone opens sign-in or is already signed in,
 * so people who never sign in download none of it.
 */
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getAuth, GithubAuthProvider, GoogleAuthProvider,
  onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup, sendPasswordResetEmail, signInWithCredential, signInWithEmailAndPassword, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc } from 'firebase/firestore/lite';
import { config, EMULATOR } from './config';
import type { RemoteDoc } from './sync';
import type { ProviderTokens } from '../desktop';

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
/* The desktop app signs in with Google or GitHub in the person's own browser (Google refuses an app's own window). */

const credentialFor = (id: 'google' | 'github', t: ProviderTokens) =>
  id === 'github' ? GithubAuthProvider.credential(t.accessToken ?? '') : GoogleAuthProvider.credential(t.idToken ?? null, t.accessToken ?? null);

/** In the app: signs in as the person the browser page signed in. */
export const signInTokens = (id: 'google' | 'github', t: ProviderTokens) => signInWithCredential(auth, credentialFor(id, t));

/** On the browser page: signs in with the pop-up, keeps the provider's tokens for the app, and signs this browser out again.
 *  Called straight from the click, like signInPopup. */
export async function tokensFromPopup(id: 'google' | 'github'): Promise<ProviderTokens> {
  const result = await signInWithPopup(auth, provider(id));
  const c = id === 'github' ? GithubAuthProvider.credentialFromResult(result) : GoogleAuthProvider.credentialFromResult(result);
  await signOut(auth).catch(() => { /* the app has what it needs either way */ });
  if (!c || (!c.idToken && !c.accessToken)) throw Object.assign(new Error('no credential'), { code: 'auth/internal-error' });
  return { idToken: c.idToken, accessToken: c.accessToken };
}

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
/** The same check in the desktop app, with tokens from a sign-in in the person's own browser. */
export async function confirmIdentityTokens(id: 'google' | 'github', t: ProviderTokens): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('signed out');
  await reauthenticateWithCredential(user, credentialFor(id, t));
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
