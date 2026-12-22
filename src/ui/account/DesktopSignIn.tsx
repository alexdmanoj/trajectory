import { useEffect, useState } from 'react';
import { signInMessage } from '../../auth/errors';
import type * as Firebase from '../../auth/firebase';
import { BrandMark } from '../BrandMark';
import { GitHubMark, GoogleMark } from './AuthDialog';
import './auth.css';

type Step = 'loading' | 'ready' | 'busy' | 'done' | 'failed';

/**
 * The page the desktop app opens in the person's own web browser, because Google won't sign anyone in inside an app's own
 * window. The person signs in here; the page hands Google's or GitHub's answer to the app (over its address on this
 * computer, with the one-time code the app put in the link) and signs this browser out again.
 */
export default function DesktopSignIn() {
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const id: 'google' | 'github' = params.get('with') === 'github' ? 'github' : 'google';
  const code = params.get('code') ?? '';
  const company = id === 'google' ? 'Google' : 'GitHub';
  const [fb, setFb] = useState<typeof Firebase | null>(null);
  const [step, setStep] = useState<Step>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Sign in to the Trajectory app';
    import('../../auth/firebase')
      .then((m) => { setFb(() => m); setStep('ready'); })
      .catch(() => { setStep('failed'); setError('Sign-in couldn’t load. Check your internet, then try again.'); });
  }, []);

  const go = () => {
    if (!fb) return;
    setStep('busy'); setError('');
    const started = fb.tokensFromPopup(id); // straight from the click, so the browser allows the window
    void started
      .then(async (tokens) => {
        const r = await fetch('/__signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, provider: id, ...tokens }) });
        if (!r.ok) throw Object.assign(new Error('handoff'), { code: 'handoff' });
        setStep('done');
      })
      .catch((e: { code?: string }) => {
        if (e?.code === 'handoff') { setStep('failed'); setError(`This sign-in link has run out. In the Trajectory app, click Continue with ${company} again.`); return; }
        setStep('ready');
        setError(signInMessage(e) || `The ${company} window closed before you finished. Try again.`);
      });
  };

  return (
    <main className="desktop-signin">
      <div className="desktop-signin-card auth-modal">
        <p className="desktop-signin-brand"><BrandMark /> Trajectory</p>
        {step === 'done' ? (
          <>
            <h1>You’re signed in</h1>
            <p className="auth-lede">Go back to the Trajectory app: it’s signed in now. You can close this tab.</p>
          </>
        ) : (
          <>
            <h1>Sign in to the Trajectory app</h1>
            <p className="auth-lede">{company} doesn’t allow signing in inside an app’s own window, so the app sent you here. Sign in, then go back to the app.</p>
            {code ? (
              <button type="button" className="btn auth-provider" disabled={step !== 'ready'} onClick={go}>
                {id === 'google' ? <GoogleMark /> : <GitHubMark />}
                <span>{step === 'busy' ? `Waiting for ${company}…` : step === 'loading' ? 'One moment…' : `Continue with ${company}`}</span>
              </button>
            ) : (
              <p className="auth-msg bad" role="alert">This page needs to be opened from the Trajectory app. In the app, click Sign in, then Continue with {company}.</p>
            )}
            {error && <p className="auth-msg bad" role="alert">{error}</p>}
          </>
        )}
      </div>
    </main>
  );
}
