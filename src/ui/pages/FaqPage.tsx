import type { ReactNode } from 'react';
import { authConfigured } from '../../auth/config';
import { useUI } from '../../store/ui';
import { PageShell } from './PageShell';

export function FaqPage() {
  const go = useUI((s) => s.go);
  const toValidation = <button className="link inline" onClick={() => go('validation')}>How it’s checked</button>;
  const toFeedback = <button className="link inline" onClick={() => go('feedback')}>Feedback page</button>;
  const groups: Array<[string, Array<[string, ReactNode]>]> = [
    ['If you use OpenRocket', [
      ['Is this meant to replace OpenRocket?', <>No. OpenRocket is established and open source, and it does things Trajectory doesn’t. Trajectory is a browser-based option that reads and writes the same .ork files.</>],
      ['Can I open my .ork files?', <>Yes. Use “Import from OpenRocket” on the home page, or drop the file on the page. If something in the file isn’t supported, you get a warning. Check the warnings before relying on the result.</>],
      ['Can I take a design back to OpenRocket?', <>Yes, with “Export for OpenRocket” in the editor’s Tools menu. Open the file in OpenRocket and check it, especially for unusual parts.</>],
      ['How close are the numbers?', <>On 122 designs made in Trajectory and flown by OpenRocket 24.12, apogee differed by a median of 0.32% and all were within 5%. On OpenRocket’s own examples, all 19 single-stage flights and 30 of 32 staged, booster, pod and cluster flights were within 5%. Details are on {toValidation}.</>],
      ['What can’t it do?', <>It flies one parachute, so dual deployment isn’t simulated. It has no roll, no interference drag between boosters and core, and no off-axis thrust. It has no simulation scripting or extensions. Transonic drag is the least accurate part, and streamers haven’t been compared in a flight.</>],
      ['Do you use OpenRocket’s methods?', <>Many of them, from its published technical documentation, and its streamer formula comes from its source. Trajectory is not affiliated with OpenRocket.</>],
    ]],
    ['Trusting the results', [
      ['Has it been tested against real flights?', <>Not yet. Agreeing with another simulator shows the methods are implemented consistently, not that a real rocket will do the same. If you have an altimeter log and the matching design, please send them through the {toFeedback}.</>],
      ['Can I use it to decide whether a rocket is safe to fly?', <>Not on its own. Use it as an estimate, check anything important another way, and follow your club’s safety code and range safety officer.</>],
      ['Was this made with AI?', <>Most of the code was written with an AI coding assistant, Claude Code, directed and tested by the author. No AI model runs inside the app. The source is public, so you can check it.</>],
    ]],
    ['Using it', [
      ['Does it cost anything or need an account?', authConfigured ? <>It’s free, and everything works without an account. Signing in only keeps your saved rockets with you on other computers.</> : <>No. It’s free and there are no accounts.</>],
      ['Where are my designs kept?', <>In your browser, on your device.{authConfigured ? ' If you sign in, the rockets saved to My rockets are also kept with your account.' : ''} Clearing browser data removes the copies in the browser, so make a backup in Settings or save the design file.</>],
      ['Does anything get sent anywhere?', <>{authConfigured ? 'Nothing about your designs is uploaded unless you sign in; then your saved rockets are. ' : 'Your designs are not uploaded. '}A weather forecast is requested from Open-Meteo when you ask for one, the landing map loads map pictures from OpenStreetMap or Esri, and flying at a real place loads satellite pictures from the US Geological Survey or Esri, building shapes from OpenFreeMap and land heights from Terrain Tiles on Amazon.</>],
      ['Does it work offline?', <>You can turn on offline use in Settings, under Your data. Weather and maps still need the internet.</>],
    ]],
  ];
  return (
    <PageShell title="Questions and answers" lede="Straight answers, including what Trajectory can’t do.">
      {groups.map(([name, items]) => (
        <section key={name} className="val-block">
          <h2>{name}</h2>
          {items.map(([q, a]) => (
            <details key={q} className="faq">
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
      ))}
    </PageShell>
  );
}
