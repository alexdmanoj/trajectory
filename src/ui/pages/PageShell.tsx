import type { ReactNode } from 'react';
import { AccountButton } from '../account/AccountButton';
import { useSettings } from '../../store/settings';
import { landing, useUI, type Route } from '../../store/ui';
import '../../pages.css';
import { BrandMark } from '../BrandMark';

const LINKS: Array<[Route, string]> = [['home', 'Home'], ['about', 'About'], ['faq', 'Q&A'], ['feedback', 'Feedback'], ['validation', 'How it’s checked'], ['editor', 'Editor']];

/** The frame the About, Q&A and Feedback pages share: the top bar and a readable single column. */
export function PageShell({ title, lede, children }: { title: string; lede: string; children: ReactNode }) {
  const go = useUI((s) => s.go);
  const route = useUI((s) => s.route);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  return (
    <div className="home tpl-page val-page info-page">
      <header className="home-nav">
        <button className="brand link-plain" onClick={() => go(landing())}><BrandMark /> Trajectory</button>
        <nav>
          {LINKS.map(([r, label]) => <button key={r} className="link" aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>{label}</button>)}
          <AccountButton />
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>
      <section className="tpl-head">
        <h1>{title}</h1>
        <p className="lede">{lede}</p>
      </section>
      {children}
    </div>
  );
}
