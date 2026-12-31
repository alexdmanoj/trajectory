/** Who is signed in, their picture, and keeping their saved rockets in step. Firebase itself is loaded only when it is needed. */
import { create } from 'zustand';
import { AvatarError, isAvatar, makeAvatar } from '../auth/avatar';
import { decodeRocket, encodeRocket } from '../auth/codec';
import { authConfigured } from '../auth/config';
import { confirmMessage, pictureMessage, removeMessage, signInMessage, syncMessage } from '../auth/errors';
import type * as Firebase from '../auth/firebase';
import type { AccountUser } from '../auth/firebase';
import { dayOf, visitRecord } from '../auth/records';
import { emptyMeta, forgetAccount, planSync, trackLocal, type Meta } from '../auth/sync';
import { useTemplates } from './templates';
import { DESKTOP, desktopApp, type ProviderTokens } from '../desktop';

export type AccountView = 'signin' | 'signup' | 'reset' | 'account';
type Busy = 'google' | 'github' | 'email' | 'reset' | 'signout' | 'confirm' | 'delete';

// not under "liftoff.": these belong to this browser and must not travel in a backup file
const SIGNED_IN = 'trajectory.signedin';
const META = 'trajectory.sync.v1';
/** Whose visit was last noted from here, and on which day, so it is written once a day at most. */
const VISIT = 'trajectory.visit';
/** Remembers that this account is an admin, only so that the way to the admin panel shows. The database decides who really is one. */
const ADMIN = 'trajectory.admin';
/** A copy of the signed-in person's picture, so it shows at once. */
export const PICTURE = 'trajectory.avatar.v1';

const stored = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const readMeta = (): Meta => { try { return { ...emptyMeta(), ...(JSON.parse(stored(META) ?? '{}') as Partial<Meta>) }; } catch { return emptyMeta(); } };
const writeMeta = (m: Meta) => keep(META, JSON.stringify(m));
const cachedPicture = (uid: string): string | null => {
  try {
    const c = JSON.parse(stored(PICTURE) ?? 'null') as { uid?: string; photo?: unknown } | null;
    return c?.uid === uid && isAvatar(c.photo) ? c.photo : null;
  } catch { return null; }
};
const cachePicture = (uid: string, photo: string | null) => keep(PICTURE, photo ? JSON.stringify({ uid, photo }) : null);

interface AccountState {
  view: AccountView | null;
  /** Firebase is loaded and has said whether anyone is signed in. */
  ready: boolean;
  user: AccountUser | null;
  /** The account's own picture, if one has been added. */
  photo: string | null;
  photoBusy: boolean;
  /** Shows the way to the admin panel. Being shown it opens nothing: the database checks who is asking. */
  admin: boolean;
  busy: Busy | null;
  error: string | null;
  notice: string | null;
  sync: { state: 'idle' | 'working' | 'done' | 'error'; at: number | null; error: string | null };
  open: (view?: AccountView) => void;
  close: () => void;
  show: (view: AccountView) => void;
  popup: (id: 'google' | 'github') => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, photo?: string | null) => Promise<void>;
  choosePicture: (file: File) => Promise<void>;
  removePicture: () => Promise<void>;
  reset: (email: string) => Promise<void>;
  signOut: (removeHere: boolean) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  /** "Keep it": drops a delete that is still waiting to be confirmed. */
  keepAccount: () => void;
  syncNow: () => Promise<boolean>;
  /** Finds out who is signed in, without opening the sign-in window. */
  wake: () => Promise<void>;
  /** Asks the database whether this account is an admin. */
  checkAdmin: () => Promise<boolean>;
  /** For the admin panel: every account record and saved rocket. Refused for anyone who is not an admin. */
  readEveryone: () => ReturnType<typeof Firebase.readEveryone>;
}

let fb: typeof Firebase | null = null;
let loading: Promise<void> | null = null;
/** True while changes made by syncing are written, so they are not mistaken for the person's own. */
let applying = false;
/** True while an account is being deleted: nothing may be sent to it again. */
let closing = false;
/** Which delete request is current. Keeping the account moves it on, so a confirmation that arrives later deletes nothing. */
let deleteRequest = 0;
let queue: Promise<boolean> = Promise.resolve(true);
/** Set when the person has just asked to sign in, so the dashboard opens once it works. */
let arrive = false;
/** Counts sign-ins sent to the person's browser from the desktop app, so an answer to an older one is ignored. */
let browserRequest = 0;

const COMPANY = { google: 'Google', github: 'GitHub' } as const;
/** In the desktop app, Google and GitHub are signed in to in the person's own browser (Google refuses the app's own window). */
const viaBrowser = (): boolean => Boolean(desktopApp?.browserSignIn);
async function tokensFromBrowser(id: 'google' | 'github'): Promise<ProviderTokens> {
  const t = await desktopApp!.browserSignIn!(id);
  if (!t) throw Object.assign(new Error('not finished'), { code: 'auth/popup-closed-by-user' }); // given up, or replaced by a newer try
  return t;
}
/** A picture chosen while creating an account, waiting for the account to exist. */
let firstPicture: string | null = null;
/** Counts changes made here, so a slower read of the old picture can't undo a new one. */
let pictureRev = 0;
let pictureWrite: Promise<unknown> = Promise.resolve();
let visitWrite: Promise<unknown> = Promise.resolve();

function writeSaved(change: () => void) {
  applying = true;
  try { change(); } finally { applying = false; }
}

/** What is still running when the window is closed or opened again. A delete waiting to be confirmed is dropped. */
function leftRunning(busy: Busy | null): Busy | null {
  if (busy === 'confirm') deleteRequest++;
  return busy === 'delete' ? busy : null;
}

/** Gives up on a step that never answers, so the window can't say "Deleting…" for ever. */
function within<T>(work: Promise<T>, ms = 20_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function syncOnce(): Promise<boolean> {
  const user = useAccount.getState().user;
  if (!fb || !user || closing) return false;
  const set = useAccount.setState;
  set((s) => ({ sync: { ...s.sync, state: 'working', error: null } }));
  try {
    const store = fb.rocketStore(user.uid);
    const remote = await store.list();
    if (useAccount.getState().user?.uid !== user.uid) return false;
    const local = useTemplates.getState().user;
    const plan = planSync(local, remote, readMeta(), user.uid);
    const list = local.filter((t) => !plan.drop.includes(t.id));
    for (const d of plan.take) {
      const item = decodeRocket(d);
      if (!item) continue; // unreadable: left where it is on the server
      const i = list.findIndex((t) => t.id === item.id);
      if (i >= 0) list[i] = item; else list.push(item);
    }
    if (plan.drop.length || plan.take.length) writeSaved(() => useTemplates.setState({ user: [...list].sort((a, b) => b.createdAt - a.createdAt) }));
    writeMeta(plan.meta);
    for (const id of plan.send) {
      const t = list.find((x) => x.id === id);
      if (t) await store.put(encodeRocket(t));
    }
    for (const g of plan.sendGone) {
      await store.put({ id: g.id, updatedAt: g.at, deleted: true, data: '' });
      const meta = readMeta();
      delete meta.gone[g.id];
      writeMeta(meta);
    }
    set({ sync: { state: 'done', at: Date.now(), error: null } });
    return true;
  } catch (e) {
    set((s) => ({ sync: { state: 'error', at: s.sync.at, error: syncMessage(e) } }));
    return false;
  }
}

/** Notes that the account was used today. Nothing waits for it or complains about it: it is only a count. */
async function noteVisit(): Promise<void> {
  const user = useAccount.getState().user;
  if (!fb || !user || closing) return;
  const mark = `${user.uid}:${dayOf(Date.now())}`;
  if (stored(VISIT) === mark) return;
  try {
    const store = fb.recordStore(user.uid);
    const next = visitRecord(await store.get(), user, DESKTOP ? 'desktop' : 'web');
    if (closing || useAccount.getState().user?.uid !== user.uid) return;
    if (next) await store.put(next);
    keep(VISIT, mark);
  } catch { /* offline, or the database does not take these yet: another day will do */ }
}

async function loadPicture(): Promise<void> {
  const user = useAccount.getState().user;
  if (!fb || !user || closing) return;
  await pictureWrite.catch(() => {}); // read after anything still being written
  const rev = pictureRev;
  try {
    const found = await fb.pictureStore(user.uid).get();
    if (rev !== pictureRev || useAccount.getState().user?.uid !== user.uid) return;
    const photo = isAvatar(found) ? found : null;
    cachePicture(user.uid, photo);
    useAccount.setState({ photo });
  } catch { /* keep what is showing; the sync line already says when the account can't be reached */ }
}

/** Show the new picture at once, then save it. If it can't be saved, the old one comes back. `null` removes it. */
async function savePicture(photo: string | null): Promise<void> {
  const user = useAccount.getState().user;
  if (!fb || !user || closing) return;
  const before = useAccount.getState().photo;
  const rev = ++pictureRev;
  useAccount.setState({ photo, photoBusy: true, error: null, notice: null });
  const store = fb.pictureStore(user.uid);
  const write = pictureWrite.catch(() => {}).then(() => (photo ? store.set(photo) : store.remove()));
  pictureWrite = write;
  const current = () => rev === pictureRev && useAccount.getState().user?.uid === user.uid;
  try {
    await write;
    if (current()) { cachePicture(user.uid, photo); useAccount.setState({ photoBusy: false }); }
  } catch (e) {
    if (current()) useAccount.setState({ photo: before, photoBusy: false, error: pictureMessage(e) });
  }
}

function load(): Promise<void> {
  loading ??= import('../auth/firebase').then((module) => {
    fb = module;
    module.watchUser((user) => {
      const was = useAccount.getState().user?.uid;
      keep(SIGNED_IN, user?.uid ?? null);
      if (!user) { keep(PICTURE, null); keep(ADMIN, null); keep(VISIT, null); pictureRev++; }
      useAccount.setState((s) => ({
        ready: true, user,
        photo: !user ? null : user.uid === was ? s.photo : cachedPicture(user.uid),
        photoBusy: user && user.uid === was ? s.photoBusy : false,
        admin: !!user && stored(ADMIN) === user.uid,
        view: !s.view ? null : user ? 'account' : s.view === 'account' ? 'signin' : s.view,
        sync: user && user.uid === was ? s.sync : { state: 'idle', at: null, error: null },
      }));
      if (user && user.uid !== was) {
        // someone who has just signed in goes to their dashboard (not someone whose sign-in is only being restored)
        const just = arrive;
        arrive = false;
        if (typeof location !== 'undefined') void import('./ui').then(({ signedInNow }) => signedInNow(just)); // no page to change outside a browser
        void useAccount.getState().syncNow();
        const first = firstPicture;
        firstPicture = null;
        void (first ? savePicture(first) : loadPicture());
        visitWrite = noteVisit();
      }
    });
  }).catch(() => {
    loading = null; // offline before it was ever fetched: try again next time
    useAccount.setState({ error: 'Sign-in couldn’t load. Check your internet and try again.' });
  });
  return loading;
}

/** Runs one sign-in action, with the busy state and a plain message if it fails. */
async function attempt(busy: Busy, action: () => Promise<unknown>): Promise<boolean> {
  useAccount.setState({ busy, error: null, notice: null });
  try {
    await action();
    useAccount.setState({ busy: null });
    return true;
  } catch (e) {
    arrive = false;
    useAccount.setState({ busy: null, error: signInMessage(e) || null });
    return false;
  }
}

export const useAccount = create<AccountState>()((set, get) => ({
  view: null,
  ready: false,
  user: null,
  photo: null,
  photoBusy: false,
  admin: false,
  busy: null,
  error: null,
  notice: null,
  sync: { state: 'idle', at: null, error: null },

  open: (view) => {
    set({ view: get().user ? 'account' : view ?? 'signin', error: null, notice: null, busy: leftRunning(get().busy) });
    if (authConfigured) void load();
  },
  close: () => {
    const busy = get().busy;
    if ((busy === 'google' || busy === 'github' || busy === 'confirm') && viaBrowser()) { browserRequest++; void desktopApp!.cancelBrowserSignIn?.(); }
    set({ view: null, error: null, notice: null, busy: leftRunning(busy) });
  },
  show: (view) => set({ view, error: null, notice: null }),

  popup: (id) => {
    if (!fb) return;
    firstPicture = null; arrive = true;
    if (viaBrowser()) {
      const request = ++browserRequest;
      set({ busy: id, error: null, notice: `Finish signing in with ${COMPANY[id]} in your web browser. This window carries on by itself once you have.` });
      void (async () => {
        try {
          const t = await tokensFromBrowser(id);
          if (request !== browserRequest) return;
          await fb!.signInTokens(id, t);
          if (request === browserRequest) set({ busy: null, notice: null });
        } catch (e) {
          if (request !== browserRequest) return; // a newer try is under way
          arrive = false;
          const bad = (e as { code?: string })?.code === 'auth/invalid-credential';
          set({ busy: null, notice: null, error: bad ? `${COMPANY[id]}’s answer couldn’t be used. Try again.` : signInMessage(e) || null });
        }
      })();
      return;
    }
    const started = fb.signInPopup(id); // before anything else happens, so the browser allows the window
    void attempt(id, () => started);
  },
  signIn: async (email, password) => {
    if (!fb) return;
    firstPicture = null; arrive = true;
    await attempt('email', () => fb!.signInEmail(email.trim(), password));
  },
  signUp: async (email, password, photo) => {
    if (!fb) return;
    firstPicture = photo ?? null; arrive = true;
    if (!(await attempt('email', () => fb!.signUpEmail(email.trim(), password)))) firstPicture = null;
  },
  choosePicture: async (file) => {
    set({ photoBusy: true, error: null, notice: null });
    try {
      await savePicture(await makeAvatar(file));
    } catch (e) {
      set({ error: e instanceof AvatarError ? e.message : 'That picture couldn’t be used. Try another.' });
    }
    set({ photoBusy: false });
  },
  removePicture: () => savePicture(null),
  reset: async (email) => {
    if (!fb) return;
    // the same answer whether or not there is such an account
    if (await attempt('reset', () => fb!.resetPassword(email.trim()).catch((e: { code?: string }) => { if (e.code !== 'auth/user-not-found') throw e; }))) {
      set({ notice: `If there’s an account for ${email.trim()}, a link to set a new password is on its way. Check your spam folder too.` });
    }
  },

  signOut: async (removeHere) => {
    const user = get().user;
    if (!fb || !user) return;
    set({ busy: 'signout', error: null });
    // never remove rockets from this computer before the account has the latest copy
    if (removeHere && !(await get().syncNow())) {
      set({ busy: null, error: 'Your latest changes couldn’t be saved to your account, so nothing was removed. Try again when you’re online, or sign out without removing.' });
      return;
    }
    if (!(await attempt('signout', () => fb!.signOutUser()))) return;
    if (removeHere) {
      const meta = readMeta();
      writeSaved(() => useTemplates.setState((s) => ({ user: s.user.filter((t) => meta.owners[t.id] !== user.uid) })));
      writeMeta(forgetAccount(meta, user.uid));
    }
    set({ view: null });
  },

  deleteAccount: async (password) => {
    const user = get().user;
    if (!fb || !user || get().busy) return;
    const request = ++deleteRequest;
    const way: 'google' | 'github' = user.providers.includes('google.com') ? 'google' : 'github';
    const proof = password === undefined && viaBrowser()
      ? tokensFromBrowser(way).then((t) => fb!.confirmIdentityTokens(way, t))
      : fb.confirmIdentity(password); // first, for the same pop-up reason as signing in
    set({ busy: 'confirm', error: null, notice: null });
    try {
      await proof;
    } catch (e) {
      const company = user.providers.includes('google.com') ? 'Google' : user.providers.includes('github.com') ? 'GitHub' : null;
      if (request === deleteRequest) set({ busy: null, error: confirmMessage(e, company) });
      return;
    }
    // kept after all, or someone else is signed in by now: delete nothing
    if (request !== deleteRequest || get().user?.uid !== user.uid) return;
    set({ busy: 'delete' });
    closing = true;
    try {
      await within(queue); // let a sync that is already running finish before emptying the account
      await within(pictureWrite.catch(() => {}));
      await within(visitWrite);
      await within(fb.rocketStore(user.uid).removeAll());
      await within(fb.pictureStore(user.uid).remove());
      // refused only while the database does not keep these records yet, and then there is none to remove
      await within(fb.recordStore(user.uid).remove().catch((e: { code?: string }) => { if (e?.code !== 'permission-denied') throw e; }));
      cachePicture(user.uid, null);
      set({ photo: null });
      await within(fb.deleteCurrentUser());
      writeMeta(forgetAccount(readMeta(), user.uid));
      set({ busy: null, view: 'signin', notice: 'Your account and everything kept with it are deleted. The rockets in this browser are still here.' });
    } catch (e) {
      set({ busy: null, error: removeMessage(e) });
    }
    closing = false;
  },
  keepAccount: () => {
    if (get().busy === 'delete') return; // too late to stop
    deleteRequest++;
    set({ busy: null, error: null });
  },

  syncNow: () => {
    queue = queue.then(syncOnce, syncOnce);
    return queue;
  },

  wake: () => (authConfigured ? load() : Promise.resolve()),
  checkAdmin: async () => {
    const user = get().user;
    if (!fb || !user) return false;
    const admin = await fb.isAdmin(user.uid);
    if (get().user?.uid !== user.uid) return false;
    keep(ADMIN, admin ? user.uid : null);
    set({ admin });
    return admin;
  },
  readEveryone: async () => {
    if (!fb || !get().user) throw new Error('signed out');
    return fb.readEveryone();
  },
}));

let later: ReturnType<typeof setTimeout> | undefined;

/** Called once when the app starts. Does nothing at all unless sign-in is set up. */
export function startAccount(): void {
  if (!authConfigured) return;
  useTemplates.subscribe((s, prev) => {
    if (s.user === prev.user || applying) return;
    writeMeta(trackLocal(prev.user, s.user, readMeta(), useAccount.getState().user?.uid ?? stored(SIGNED_IN)));
    if (!useAccount.getState().user) return;
    clearTimeout(later);
    later = setTimeout(() => void useAccount.getState().syncNow(), 800);
  });
  const stale = () => {
    const { user, sync } = useAccount.getState();
    if (!user || (sync.state !== 'error' && Date.now() - (sync.at ?? 0) <= 60_000)) return;
    void useAccount.getState().syncNow();
    void loadPicture();
    visitWrite = noteVisit(); // a page left open over night
  };
  window.addEventListener('online', stale);
  window.addEventListener('focus', stale); // changes made on another device show up when you come back
  if (stored(SIGNED_IN)) void load();
}
