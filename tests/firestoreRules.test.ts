/**
 * Tries the real database rules (firestore.rules) on Firebase's local test server, as an admin, as other people and signed out.
 * Skipped unless that server is running: `npx firebase-tools@15 emulators:start --project demo-trajectory`, then
 * `FIREBASE_EMULATOR=1 npx vitest run tests/firestoreRules.test.ts`.
 */
import { deleteApp, initializeApp, setLogLevel, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, query, serverTimestamp, setDoc, startAfter, type Firestore } from 'firebase/firestore/lite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PROJECT = 'demo-trajectory', DOCS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
setLogLevel('silent'); // every refusal below would be written out
const apps: FirebaseApp[] = [];
interface Person { uid: string; email: string; db: Firestore }
let seq = 0;

async function connect(email?: string): Promise<Person> {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT }, `t${seq++}`);
  apps.push(app);
  const auth = getAuth(app), db = getFirestore(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  if (!email) return { uid: '', email: '', db };
  const { user } = await createUserWithEmailAndPassword(auth, email, 'only-for-the-test-server');
  return { uid: user.uid, email, db };
}
/** What the Firebase console does: it is not held to the rules. */
const console_ = (method: string, path: string, body?: object) =>
  fetch(`${DOCS}/${path}`, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

const no = (work: Promise<unknown>) => expect(work).rejects.toMatchObject({ code: 'permission-denied' });
const record = (p: Person, more: object = {}) => ({ email: p.email, name: 'Pat', joined: 1_750_000_000_000, lastSeen: serverTimestamp(), days: 1, app: 'web', ...more });
const rocket = { updatedAt: 1, deleted: false, data: '{}' };

describe.skipIf(!process.env.FIREBASE_EMULATOR)('who may see what', () => {
  let boss: Person, pat: Person, sam: Person, stranger: Person;
  beforeAll(async () => {
    const t = crypto.randomUUID();
    [boss, pat, sam, stranger] = await Promise.all([connect(`boss${t}@example.test`), connect(`pat${t}@example.test`), connect(`sam${t}@example.test`), connect()]);
    await console_('PATCH', `admins/${boss.uid}`, { fields: {} });
    await setDoc(doc(pat.db, 'users', pat.uid), record(pat));
    await setDoc(doc(pat.db, 'users', pat.uid, 'rockets', 'r1'), rocket);
  }, 30_000);
  afterAll(async () => { await Promise.all(apps.map((a) => deleteApp(a))); });

  it('lets an admin list every account and every rocket, a page at a time', async () => {
    const people = await getDocs(query(collection(boss.db, 'users'), limit(200)));
    expect(people.docs.map((d) => d.id)).toContain(pat.uid);
    const all = collectionGroup(boss.db, 'rockets'), first = await getDocs(query(all, limit(1)));
    expect(first.size).toBe(1);
    await getDocs(query(all, startAfter(first.docs[0]!), limit(200)));
    expect((await getDocs(all)).docs.map((d) => d.ref.path)).toContain(`users/${pat.uid}/rockets/r1`);
  });
  it('lets an admin change nothing that belongs to someone else, nor open their picture', async () => {
    await no(setDoc(doc(boss.db, 'users', pat.uid), record(boss)));
    await no(deleteDoc(doc(boss.db, 'users', pat.uid)));
    await no(setDoc(doc(boss.db, 'users', pat.uid, 'rockets', 'r1'), rocket));
    await no(deleteDoc(doc(boss.db, 'users', pat.uid, 'rockets', 'r1')));
    await no(getDoc(doc(boss.db, 'users', pat.uid, 'profile', 'main')));
  });
  it.each([['another person', () => sam], ['someone signed out', () => stranger]])('shows %s nothing', async (_, who) => {
    const { db } = who();
    await no(getDocs(collection(db, 'users')));
    await no(getDocs(collectionGroup(db, 'rockets')));
    await no(getDoc(doc(db, 'users', pat.uid)));
    await no(getDoc(doc(db, 'users', pat.uid, 'rockets', 'r1')));
    await no(getDocs(collection(db, 'users', pat.uid, 'rockets')));
    await no(getDocs(collection(db, 'admins')));
    await no(getDoc(doc(db, 'admins', boss.uid)));
  });
  it('lets nobody make themselves or anyone else an admin', async () => {
    await no(setDoc(doc(sam.db, 'admins', sam.uid), {}));
    await no(setDoc(doc(sam.db, 'admins', sam.uid), { admin: true }));
    await no(setDoc(doc(boss.db, 'admins', sam.uid), {}));
    await no(deleteDoc(doc(boss.db, 'admins', boss.uid)));
    expect((await getDoc(doc(sam.db, 'admins', sam.uid))).exists()).toBe(false);
    expect((await getDoc(doc(boss.db, 'admins', boss.uid))).exists()).toBe(true);
  });
  it('shuts an admin out again once they are off the list', async () => {
    const was = await connect(`was${crypto.randomUUID()}@example.test`);
    await console_('PATCH', `admins/${was.uid}`, { fields: {} });
    await getDocs(collection(was.db, 'users'));
    await console_('DELETE', `admins/${was.uid}`);
    await no(getDocs(collection(was.db, 'users')));
  });
  it('keeps a person’s own record honest', async () => {
    const mine = doc(sam.db, 'users', sam.uid);
    await no(setDoc(mine, record(sam, { email: boss.email })));
    await no(setDoc(mine, record(sam, { days: 40 })));
    await no(setDoc(mine, record(sam, { lastSeen: 5 })));
    await no(setDoc(mine, record(sam, { note: 'hello' })));
    await no(setDoc(mine, record(sam, { name: 'x'.repeat(201) })));
    await no(setDoc(doc(sam.db, 'users', pat.uid), record(sam)));
    await setDoc(mine, record(sam));
    await setDoc(mine, record(sam, { days: 2 }));
    await no(setDoc(mine, record(sam, { days: 9 })));
    await no(setDoc(mine, record(sam, { days: 2, joined: 5 })));
    expect((await getDoc(mine)).data()).toMatchObject({ days: 2, email: sam.email });
    await deleteDoc(mine);
    await deleteDoc(mine); // deleting an account must work without a record too
  });
  it('still lets people keep their own rockets', async () => {
    const own = collection(sam.db, 'users', sam.uid, 'rockets');
    await setDoc(doc(own, 'a'), rocket);
    expect((await getDocs(own)).size).toBe(1);
    await deleteDoc(doc(own, 'a'));
    await no(setDoc(doc(own, 'b'), { ...rocket, extra: 1 }));
  });
});
