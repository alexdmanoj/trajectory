import { useState } from 'react';
import { PageShell } from './PageShell';

const EMAIL = 'alexdmanoj@gmail.com';
const ISSUES = 'https://github.com/alexdmanoj/trajectory/issues/new';
const KINDS = ['Something is broken', 'A number looks wrong', 'An idea or request', 'Real flight data', 'Something else'] as const;

/**
 * The site has no server, so nothing is collected here: the page writes the message and hands it to the person's own
 * email app or to GitHub, and it is only sent when they send it there.
 */
export function FeedbackPage() {
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [text, setText] = useState('');
  const [browser, setBrowser] = useState(false);
  const [note, setNote] = useState('');
  const ready = text.trim().length > 0;
  const title = `Trajectory feedback: ${kind}`;
  const body = text.trim() + (browser ? `\n\nBrowser: ${navigator.userAgent}\nWindow: ${window.innerWidth} x ${window.innerHeight}` : '');

  const gmail = () => {
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(EMAIL)}&su=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
    setNote('Gmail opened in a new tab with the message filled in. Press send there. You may be asked to sign in first.');
  };
  const email = () => {
    window.location.href = `mailto:${EMAIL}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    setNote(`Your email app should open with the message filled in. Press send there. If nothing opened, copy the message and email it to ${EMAIL}.`);
  };
  const github = () => {
    window.open(`${ISSUES}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
    setNote('GitHub opened in a new tab. Check the text, then submit it there.');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${title}\n\n${body}`); setNote('Copied.'); }
    catch { setNote('Your browser blocked copying. Select the text and copy it yourself.'); }
  };

  return (
    <PageShell title="Feedback" lede="Tell us what broke, what looks wrong or what you wish it did.">
      <section className="val-block">
        <fieldset className="fb-kinds">
          <legend>What is it about?</legend>
          {KINDS.map((k) => <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {k}</label>)}
        </fieldset>
        <label className="fb-text">
          <span>Your message</span>
          <textarea rows={7} maxLength={1500} value={text} onChange={(e) => { setText(e.target.value); setNote(''); }}
            placeholder={kind === 'A number looks wrong' ? 'Which number, what you expected, and what you compared it with' : kind === 'Real flight data' ? 'Motor, weather and how high it really went' : 'What happened, and what you were doing'} />
        </label>
        {(kind === 'Real flight data' || kind === 'A number looks wrong') && <p className="muted">Please attach your design file (and altimeter log, if you have one) to the email or GitHub issue.</p>}
        <label className="fb-check"><input type="checkbox" checked={browser} onChange={(e) => setBrowser(e.target.checked)} /> Include my browser and window size</label>
        <div className="fb-send">
          <button className="btn primary" disabled={!ready} onClick={gmail}>Open in Gmail</button>
          <button className="btn" disabled={!ready} onClick={email}>Use my email app</button>
          <button className="btn" disabled={!ready} onClick={github}>Post on GitHub</button>
          <button className="btn" disabled={!ready} onClick={copy}>Copy message</button>
        </div>
        <p role="status">{note}</p>
        <p className="muted">Nothing is sent until you send it from your email or GitHub. GitHub posts are public and need a GitHub account.</p>
      </section>
    </PageShell>
  );
}
