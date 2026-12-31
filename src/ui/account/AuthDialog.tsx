import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AVATAR_TYPES, AvatarError, makeAvatar } from '../../auth/avatar';
import { authConfigured, SIGN_IN_WITH } from '../../auth/config';
import { useAccount } from '../../store/account';
import { showMineNext, useTemplates } from '../../store/templates';
import { useUI } from '../../store/ui';
import { initialOf } from './AccountButton';
import './auth.css';

const TITLE = { signin: 'Sign in', signup: 'Create an account', reset: 'Reset your password', account: 'Your account' } as const;
const WITH: Record<string, string> = { 'google.com': 'Google', 'github.com': 'GitHub', password: 'email and password' };

export const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
export const GitHubMark = () => (
  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
);

function Messages() {
  const error = useAccount((s) => s.error);
  const notice = useAccount((s) => s.notice);
  return (
    <>
      {error && <p className="auth-msg bad" role="alert">{error}</p>}
      {notice && <p className="auth-msg" role="status">{notice}</p>}
    </>
  );
}

function SetupNote() {
  if (authConfigured) return null;
  return <p className="auth-msg bad">Sign-in isn’t connected yet. Follow docs/SIGN-IN.md, then reload. This note shows only while developing.</p>;
}

const Person = () => (
  <svg viewBox="0 0 16 16" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M8 8a2.8 2.8 0 100-5.6A2.8 2.8 0 008 8zm-5.2 5.6c.5-2.6 2.6-4 5.2-4s4.7 1.4 5.2 4" /></svg>
);

/** A round picture to press, with words beside it and links to change or remove it. */
function PicturePicker({ photo, fallback, busy, onFile, onRemove, children }: { photo: string | null; fallback: ReactNode; busy: boolean; onFile: (f: File) => void; onRemove: () => void; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const label = photo ? 'Change picture' : 'Add a picture';
  return (
    <div className="auth-picture">
      <button type="button" className="auth-face" disabled={busy} onClick={choose} aria-label={label} title={label}>
        <span className="avatar huge" aria-hidden="true">{photo ? <img src={photo} alt="" /> : fallback}</span>
        <span className="auth-face-edit" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 5h2.6l1.2-1.8h4.4L11.4 5H14v8H2zM8 11a2.2 2.2 0 100-4.4A2.2 2.2 0 008 11z" /></svg></span>
      </button>
      <div className="auth-picture-text">
        {children}
        <div className="auth-picture-links">
          <button type="button" className="link small" disabled={busy} onClick={choose}>{busy ? 'Saving…' : label}</button>
          {photo && !busy && <button type="button" className="link small" onClick={onRemove}>Remove picture</button>}
        </div>
      </div>
      {/* the value is cleared so that choosing the same file again still counts */}
      <input ref={input} type="file" hidden accept={AVATAR_TYPES.join(',')} aria-label="Picture file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </div>
  );
}

/** The picture on the create-account form. It is only saved once the account exists. */
function NewPicture({ photo, set }: { photo: string | null; set: (p: string | null) => void }) {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const use = (file: File) => {
    setWorking(true);
    setProblem(null);
    makeAvatar(file).then(set, (e) => setProblem(e instanceof AvatarError ? e.message : 'That picture couldn’t be used. Try another.')).finally(() => setWorking(false));
  };
  return (
    <>
      <PicturePicker photo={photo} fallback={<Person />} busy={working} onFile={use} onRemove={() => set(null)}>
        <strong>Profile picture</strong>
        <span className="muted small">Optional. The middle is cropped to a circle.</span>
      </PicturePicker>
      {problem && <p className="auth-msg bad" role="alert">{problem}</p>}
    </>
  );
}

function SignIn({ creating }: { creating: boolean }) {
  const { ready, busy, popup, signIn, signUp, show, close } = useAccount();
  const go = useUI((s) => s.go);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [picture, setPicture] = useState<string | null>(null);
  const off = !ready || busy !== null;
  const submit = (e: FormEvent) => { e.preventDefault(); void (creating ? signUp(email, password, picture) : signIn(email, password)); };
  const social = SIGN_IN_WITH.google || SIGN_IN_WITH.github;
  return (
    <>
      <SetupNote />
      <p className="auth-lede">Keep your saved rockets with you on any computer. Everything else works without an account.</p>
      {SIGN_IN_WITH.google && <button type="button" className="btn auth-provider" disabled={off} onClick={() => popup('google')}><GoogleMark /><span>{busy === 'google' ? 'Waiting for Google…' : 'Continue with Google'}</span></button>}
      {SIGN_IN_WITH.github && <button type="button" className="btn auth-provider" disabled={off} onClick={() => popup('github')}><GitHubMark /><span>{busy === 'github' ? 'Waiting for GitHub…' : 'Continue with GitHub'}</span></button>}
      {social && SIGN_IN_WITH.password && <div className="auth-or"><span>or</span></div>}
      {SIGN_IN_WITH.password ? (
        <form className="auth-form" onSubmit={submit}>
          {creating && <NewPicture photo={picture} set={setPicture} />}
          <label>Email<input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Password<input type="password" name="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
            {creating && <span className="muted small">At least 8 characters.</span>}
          </label>
          {!creating && <button type="button" className="link small auth-forgot" onClick={() => show('reset')}>Forgot your password?</button>}
          <Messages />
          <button type="submit" className="btn primary auth-submit" disabled={off}>{busy === 'email' ? 'One moment…' : creating ? 'Create account' : 'Sign in'}</button>
        </form>
      ) : <Messages />}
      {creating && <p className="muted small">You need to be 13 or older. An account keeps your email, your saved rockets, the days you use it, and your picture if you add one. <button type="button" className="link small" onClick={() => { close(); go('privacy'); }}>Privacy</button></p>}
      <p className="auth-switch">{creating ? 'Already have an account?' : 'New here?'} <button type="button" className="link" onClick={() => show(creating ? 'signin' : 'signup')}>{creating ? 'Sign in' : 'Create an account'}</button></p>
    </>
  );
}

function Reset() {
  const { ready, busy, reset, show } = useAccount();
  const [email, setEmail] = useState('');
  return (
    <>
      <SetupNote />
      <p className="auth-lede">Type your email and we’ll send a link to set a new password.</p>
      <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void reset(email); }}>
        <label>Email<input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <Messages />
        <button type="submit" className="btn primary auth-submit" disabled={!ready || busy !== null}>{busy === 'reset' ? 'Sending…' : 'Send the link'}</button>
      </form>
      <p className="auth-switch"><button type="button" className="link" onClick={() => show('signin')}>Back to sign in</button></p>
    </>
  );
}

function Account() {
  const { user, photo, photoBusy, admin, busy, sync, syncNow, choosePicture, removePicture, signOut, deleteAccount, keepAccount, close } = useAccount();
  const count = useTemplates((s) => s.user.length);
  const go = useUI((s) => s.go);
  const [removeHere, setRemoveHere] = useState(false);
  const [deleting, setDeleting] = useState(busy === 'delete');
  const [password, setPassword] = useState('');
  if (!user) return <p className="muted">One moment…</p>;
  const company = user.providers.includes('google.com') ? 'Google' : user.providers.includes('github.com') ? 'GitHub' : null;
  const usesPassword = company === null;
  const how = user.providers.map((p) => WITH[p] ?? p).join(' and ');
  const state = sync.state === 'working' ? 'Saving to your account…'
    : sync.state === 'error' ? sync.error
    : sync.state === 'done' ? (count === 0 ? 'Rockets you save to My rockets will be kept with your account.' : `Up to date: ${count} saved rocket${count === 1 ? '' : 's'}.`)
    : 'Not checked yet.';
  return (
    <>
      <PicturePicker photo={photo} fallback={initialOf(user)} busy={photoBusy} onFile={(f) => void choosePicture(f)} onRemove={() => void removePicture()}>
        <strong>{user.name || user.email}</strong>
        <span className="muted small">{user.name ? `${user.email}, ` : ''}signed in with {how}</span>
      </PicturePicker>
      <p className={`auth-msg${sync.state === 'error' ? ' bad' : ''}`} role="status">{state}</p>
      <div className="auth-row">
        <button className="btn" onClick={() => void syncNow()} disabled={sync.state === 'working'}>Sync now</button>
        <button className="btn" onClick={() => { close(); showMineNext(); go('templates'); }}>Open My rockets</button>
        {admin && <button className="btn" onClick={() => { close(); go('admin'); }}>Admin panel</button>}
      </div>
      <hr />
      <label className="auth-check"><input type="checkbox" checked={removeHere} onChange={(e) => setRemoveHere(e.target.checked)} /> Also remove my rockets from this computer (for shared computers)</label>
      {!deleting && <Messages />}
      <button className="btn auth-submit" disabled={busy !== null} onClick={() => void signOut(removeHere)}>{busy === 'signout' ? 'Signing out…' : 'Sign out'}</button>
      {!deleting ? <p className="auth-switch"><button type="button" className="link" onClick={() => setDeleting(true)}>Delete account…</button></p> : (
        <form className="auth-form auth-danger" onSubmit={(e) => { e.preventDefault(); void deleteAccount(usesPassword ? password : undefined); }}>
          <p>This deletes your account, your picture and the rockets kept with it. It cannot be undone. The rockets in this browser stay.</p>
          {usesPassword && <label>Your password, to confirm<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          {!usesPassword && busy === null && <p className="muted small">A {company} window will open. Choose your account there to confirm it’s you.</p>}
          {!usesPassword && busy === 'confirm' && <p className="auth-msg" role="status">Choose your account in the {company} window. Can’t see it? Look behind this window, or press Keep it and try again. Nothing is deleted until you confirm.</p>}
          <Messages />
          <div className="auth-row">
            <button type="submit" className="btn danger" disabled={busy !== null}>{busy === 'delete' ? 'Deleting…' : busy === 'confirm' ? (company ? `Waiting for ${company}…` : 'Checking…') : 'Delete my account'}</button>
            <button type="button" className="btn" disabled={busy === 'delete'} onClick={() => { keepAccount(); setDeleting(false); }}>Keep it</button>
          </div>
        </form>
      )}
    </>
  );
}

export function AuthDialog() {
  const view = useAccount((s) => s.view);
  const close = useAccount((s) => s.close);
  useEffect(() => {
    if (!view) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [view, close]);
  if (!view) return null;
  return (
    <div className="modal-back" onClick={close}>
      <div className="modal small-modal auth-modal" role="dialog" aria-modal="true" aria-label={TITLE[view]} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{TITLE[view]}</h2>
          <button className="btn small" onClick={close}>Close</button>
        </header>
        <div className="modal-body" key={view}>
          {view === 'account' ? <Account /> : view === 'reset' ? <Reset /> : <SignIn creating={view === 'signup'} />}
        </div>
      </div>
    </div>
  );
}
