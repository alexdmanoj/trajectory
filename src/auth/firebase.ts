/**
 * The only file that talks to Firebase. It is loaded when someone opens sign-in or is already signed in,
 * so people who never sign in download none of it.
 */
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, getAuth, GithubAuthProvider, GoogleAuthProvider,
  onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup, sendPasswordResetEmail, signInWithCredential, signInWithEmailAndPassword, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import {
  collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, query, serverTimestamp, setDoc, startAfter, Timestamp,
  type Query, type QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import { config, EMULATOR } from './config';
import type { AccountRecord, OwnedDoc } from './records';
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

export interface AccountUser { uid: string; email: string; name: string; providers: string[]; /** when the account was made, ms */ joined?: number }
const describe = (u: User): AccountUser => ({ uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', providers: u.providerData.map((p) => p.providerId), joined: Date.parse(u.metadata.creationTime ?? '') || undefined });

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

/** The saved rockets of one account. The database rules let nobody else change them, and only admins read them. */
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

const recordOf = (uid: string, v: Record<string, unknown>): AccountRecord => ({
  uid,
  email: typeof v.email === 'string' ? v.email : '',
  name: typeof v.name === 'string' ? v.name : '',
  joined: Number(v.joined) || 0,
  lastSeen: v.lastSeen instanceof Timestamp ? v.lastSeen.toMillis() : 0,
  days: Number(v.days) || 0,
  app: v.app === 'desktop' ? 'desktop' : 'web',
});

/** The record of one account that the admin panel lists: who it is and when it was last used. */
export function recordStore(uid: string) {
  const at = doc(db, 'users', uid);
  return {
    async get(): Promise<AccountRecord | null> { const d = (await getDoc(at)).data(); return d ? recordOf(uid, d) : null; },
    /** The server puts its own time on it. */
    put: ({ email, name, joined, days, app: where }: Omit<AccountRecord, 'uid' | 'lastSeen'>) => setDoc(at, { email, name, joined, days, app: where, lastSeen: serverTimestamp() }),
    remove: () => deleteDoc(at),
  };
}

/** Is this account on the list of admins? The list can only be changed in the Firebase console; the database checks it again on every read. */
export async function isAdmin(uid: string): Promise<boolean> {
  try { return (await getDoc(doc(db, 'admins', uid))).exists(); } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') return false; // the rules with admins in them are not published yet
    throw e;
  }
}

/** Reads a list to its end, or to `most`, a page at a time. */
async function readAll(all: Query, most: number): Promise<{ docs: QueryDocumentSnapshot[]; cut: boolean }> {
  const PAGE = 200, docs: QueryDocumentSnapshot[] = [];
  for (;;) {
    const last = docs[docs.length - 1];
    const page = (await getDocs(last ? query(all, startAfter(last), limit(PAGE)) : query(all, limit(PAGE)))).docs;
    docs.push(...page);
    if (page.length < PAGE) return { docs, cut: false };
    if (docs.length >= most) return { docs, cut: true };
  }
}

/** For admins: every account record, and every saved rocket with whose it is. The database refuses anyone else. */
export async function readEveryone(most = 2000): Promise<{ accounts: AccountRecord[]; projects: OwnedDoc[]; cut: boolean }> {
  const [people, rockets] = await Promise.all([readAll(collection(db, 'users'), most), readAll(collectionGroup(db, 'rockets'), most)]);
  return {
    accounts: people.docs.map((d) => recordOf(d.id, d.data())),
    projects: rockets.docs.flatMap((d) => {
      const v = d.data(), uid = d.ref.parent.parent?.id;
      return !uid || v.deleted === true || typeof v.data !== 'string' ? [] : [{ uid, id: d.id, updatedAt: Number(v.updatedAt) || 0, deleted: false, data: v.data }];
    }),
    cut: people.cut || rockets.cut,
  };
}
