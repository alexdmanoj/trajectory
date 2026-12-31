import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clearAll, collectBackup, restoreBackup, storageUsed } from '../../engine/backup';
import { DEFAULT_THRESHOLDS, type Thresholds } from '../../engine/thresholds';
import type { SpeedUnit } from '../../engine/units';
import { MOTOR_SOURCE, MOTORS } from '../../engine/motors';
import { authConfigured, authShown } from '../../auth/config';
import { PICTURE, useAccount } from '../../store/account';
import { useLaunch } from '../../store/launch';
import { usePlayer } from '../../store/player';
import { usePwa } from '../../store/pwa';
import { DESKTOP } from '../../desktop';
import { AppUpdateRow } from '../AppUpdates';
import { useSettings, type Accent, type CameraMode, type Look, type Motion, type Quality, type Realism, type TextSize, type ThemeMode } from '../../store/settings';
import { useSite } from '../../store/site';
import { useTour } from '../../store/tour';
import { useUI } from '../../store/ui';
import { eventOverride, nasaEventEnabled, setEventPref } from '../../config/events';
import { NumberField, PlainNumber } from '../fields';
import { MAX_TILT } from '../../engine/flight';
import { TiltDirection, useWindToward } from '../TiltDial';
import MotorBuilder from './MotorBuilder';
import { SHORTCUTS } from '../CommandPalette';
import { canBeReal, usePace } from '../player/real/detail';
import { Select } from '../Select';

/** One labelled setting: the name and what it does on the left, the control on the right. */
function Row({ label, hint, children, tour }: { label: string; hint?: ReactNode; children: ReactNode; tour?: string }) {
  return (
    <div className="set-row" data-tour={tour}>
      <div className="set-text"><div className="set-label">{label}</div>{hint && <div className="set-hint">{hint}</div>}</div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={String(o.value)} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="switch-track" aria-hidden="true"><i /></span>
      <span className="switch-text">{checked ? 'On' : 'Off'}</span>
    </label>
  );
}

const ACCENTS: Array<{ id: Accent; label: string; color: string }> = [
  { id: 'navy', label: 'Navy', color: '#0b2545' }, { id: 'orange', label: 'Orange', color: '#e8470b' }, { id: 'blue', label: 'Blue', color: '#1f5fd1' }, { id: 'green', label: 'Green', color: '#1f8a57' },
  { id: 'purple', label: 'Purple', color: '#7a3fd1' }, { id: 'red', label: 'Red', color: '#d1302a' },
];

interface Section { id: string; title: string; blurb: string; keywords: string; body: ReactNode }

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Offline use is opt-in: nothing is stored in the browser for it unless the person turns it on. */
function OfflineRow() {
  const enabled = usePwa((p) => p.enabled);
  const setEnabled = usePwa((p) => p.setEnabled);
  if (DESKTOP) return <><AppUpdateRow Row={Row} /><Row label="Works offline" hint="This is the desktop app, so all of Trajectory is on this computer already. Maps and weather still need internet."><span className="muted small">Always on</span></Row></>;
  return (
    <Row label="Keep the app for offline use" hint="Stores a copy of Trajectory in this browser (about 5 MB) so it opens without internet, for example at a launch field. Off unless you turn it on; turning it off deletes the copy. Maps and weather still need internet.">
      <Switch label="Keep the app for offline use" checked={enabled} onChange={setEnabled} />
    </Row>
  );
}

function AccountSection() {
  const user = useAccount((s) => s.user);
  const open = useAccount((s) => s.open);
  const go = useUI((s) => s.go);
  return (
    <>
      <Row label={user ? 'Signed in' : 'Not signed in'} hint={user ? user.email || user.name : 'Sign in with Google, GitHub or an email address. Everything else works without it.'}>
        <button className="btn" onClick={() => open()}>{user ? 'Manage account' : 'Sign in'}</button>
      </Row>
      <Row label="Privacy" hint="What is kept, where, and how to remove it."><button className="btn" onClick={() => go('privacy')}>Read</button></Row>
    </>
  );
}

function DataSection() {
  const [used, setUsed] = useState(() => storageUsed(localStorage));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'reset' | 'clear' | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => setUsed(storageUsed(localStorage));
  const kb = (n: number) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const res = restoreBackup(localStorage, JSON.parse(await f.text()));
      if (res.ok) { setMsg({ ok: true, text: `Restored ${res.restored} items. Reloading so everything takes effect…` }); setTimeout(() => location.reload(), 900); }
      else setMsg({ ok: false, text: res.reason });
    } catch { setMsg({ ok: false, text: 'That file could not be read as a Trajectory backup.' }); }
    if (file.current) file.current.value = '';
  };

  return (
    <>
      <OfflineRow />
      <Row label="Back up everything" hint="Your design, saved templates, settings, checklist ticks and build-sheet prices, in one file you can keep, email or move to another computer.">
        <button className="btn" onClick={() => { const b = collectBackup(localStorage); download(`trajectory-backup-${b.exported.slice(0, 10)}.json`, JSON.stringify(b, null, 1), 'application/json'); setMsg({ ok: true, text: `Saved ${Object.keys(b.data).length} items to a file.` }); }}>Download backup</button>
      </Row>
      <Row label="Restore from a backup" hint="Replaces what is saved here with what is in the file. Files that are not Trajectory backups are refused.">
        <button className="btn" onClick={() => file.current?.click()}>Choose a backup file…</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Backup file" />
      </Row>
      <Row label="Space used" hint={authConfigured ? 'Everything is kept in this browser. If you sign in, your saved rockets are also copied to your account.' : 'Everything stays on this device, in this browser. Nothing is sent anywhere.'}><span className="set-value">{kb(used)}</span></Row>
      <Row label="Reset settings" hint="Puts every option on this page back to its standard value. Your designs are not touched.">
        {confirm === 'reset'
          ? <span className="set-confirm"><button className="btn" onClick={() => { useSettings.getState().resetPrefs(); useLaunch.getState().set({ windSpeed: 0, launchAngle: 0, launchDirection: 0, railLength: 1, windShear: true, siteAltitude: 0, tempOffset: 0 }); usePlayer.getState().setCountdownOn(true); usePlayer.getState().setCountdownSeconds(5); setConfirm(null); refresh(); setMsg({ ok: true, text: 'Settings are back to standard.' }); }}>Yes, reset</button><button className="btn" onClick={() => setConfirm(null)}>Cancel</button></span>
          : <button className="btn" onClick={() => setConfirm('reset')}>Reset settings…</button>}
      </Row>
      <Row label="Delete all saved data" hint={`Removes your design, templates, settings and ticks from this browser, then starts fresh. Make a backup first if you want to keep anything.${authConfigured ? ' You are signed out first; rockets kept with an account stay there.' : ''} This cannot be undone.`}>
        {confirm === 'clear'
          ? <span className="set-confirm"><button className="btn danger" onClick={() => void (async () => { if (useAccount.getState().user) await useAccount.getState().signOut(false); localStorage.removeItem('trajectory.sync.v1'); localStorage.removeItem(PICTURE); clearAll(localStorage); location.hash = '#/'; location.reload(); })()}>Yes, delete everything</button><button className="btn" onClick={() => setConfirm(null)}>Cancel</button></span>
          : <button className="btn danger" onClick={() => setConfirm('clear')}>Delete everything…</button>}
      </Row>
      {msg && <p className={`issue-inline ${msg.ok ? '' : 'warn'}`} role="status">{msg.text}</p>}
    </>
  );
}

const BACK_LABEL = { intro: 'Back to the intro', home: 'Back to the home page', dashboard: 'Back to the dashboard', editor: 'Back to the editor', templates: 'Back to templates', settings: 'Back', validation: 'Back to How it’s checked', about: 'Back to About', faq: 'Back to Q&A', feedback: 'Back to Feedback', privacy: 'Back to Privacy', admin: 'Back to the admin panel' } as const;

/** How much of a real day the 3D flight shows. */
function RealismRow() {
  const realism = useSettings((s) => s.realism), quality = useSettings((s) => s.quality), setPrefs = useSettings((s) => s.setPrefs), slow = usePace((s) => s.slow), able = useMemo(canBeReal, []);
  const note = !able ? ' This device can only show Simple.' : realism === 'auto' && slow ? ' This device was too slow for Realistic, so Automatic shows Simple for now.' : realism === 'auto' && quality === 'low' ? ' With picture quality on Fast, Automatic shows Simple.' : '';
  return (
    <Row label="How realistic the 3D flight looks" hint={`Realistic shows the sky as it is at your launch site at that hour (sun, stars, clouds, fog), over lit ground with trees and water. Simple is always a clear day, and is the lightest. Ultra needs a strong graphics card. Automatic uses Realistic if this device keeps up.${note}`}>
      <Choice<Realism> label="How realistic the 3D flight looks" value={realism} onChange={(v) => setPrefs({ realism: v })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'simple', label: 'Simple' }, { value: 'realistic', label: 'Realistic' }, { value: 'ultra', label: 'Ultra' }]} />
    </Row>
  );
}

export default function SettingsPage() {
  const s = useSettings();
  const launch = useLaunch(), toward = useWindToward();
  const { site, setSite } = useSite();
  const player = usePlayer();
  const go = useUI((u) => u.go);
  const [query, setQuery] = useState('');
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const th = s.thresholds;
  const setTh = (p: Partial<Thresholds>) => s.setPrefs({ thresholds: { ...th, ...p } });
  const imperial = s.units === 'imperial';

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const locate = () => {
    setGeoMsg(null);
    if (!navigator.geolocation) { setGeoMsg('This browser cannot find your location.'); return; }
    navigator.geolocation.getCurrentPosition((p) => { setSite({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }); if (p.coords.altitude != null) launch.set({ siteAltitude: Math.round(p.coords.altitude) }); }, () => setGeoMsg('Could not get your location. Type the numbers instead.'), { timeout: 8000 });
  };

  const sections: Section[] = useMemo(() => [
    {
      id: 'appearance', title: 'Appearance', blurb: 'How Trajectory looks. Saved on this device.', keywords: 'style look fluid smooth soft sharp rounded flight deck classic openrocket layout editor old ui veteran theme dark light night colour color accent text size font zoom bigger motion animation contrast accessibility standby screensaver idle sleep',
      body: (
        <>
          <Row label="Style" hint={s.editorStyle === 'openrocket' ? 'The OpenRocket layout is on, so every page uses its plain desktop look and this choice waits until you switch back to the Trajectory layout.' : 'Fluid is rounded and soft, with springy motion. Flight deck is sharp and ruled, like a drawing sheet. Classic is the original look. Your theme and accent colour stay as you set them.'}>
            <Choice<Look> label="Style" value={s.look} onChange={(v) => s.setPrefs({ look: v })} options={[{ value: 'fluid', label: 'Fluid' }, { value: 'flight', label: 'Flight deck' }, { value: 'classic', label: 'Classic' }]} />
          </Row>
          <Row label="Editor layout" hint="OpenRocket puts the parts tree beside a grid of Add buttons, the rocket figure underneath with its numbers in the corners, a window for the selected part, and a Flight simulations tab. Every page and window then takes on OpenRocket’s plain grey look. Phones and narrow windows keep the Trajectory editor.">
            <Choice<'modern' | 'openrocket'> label="Editor layout" value={s.editorStyle} onChange={(v) => s.setPrefs({ editorStyle: v })} options={[{ value: 'modern', label: 'Trajectory' }, { value: 'openrocket', label: 'OpenRocket' }]} />
          </Row>
          <Row label="Theme" hint="“Same as my device” follows your computer or phone."><Choice<ThemeMode> label="Theme" value={s.themeMode} onChange={(v) => s.setPrefs({ themeMode: v })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Same as my device' }]} /></Row>
          <Row label="Accent colour" hint="Used for buttons, the selected part and the highlights.">
            <div className="swatches" role="group" aria-label="Accent colour">{ACCENTS.map((a) => <button key={a.id} className="swatch" style={{ background: a.color }} aria-pressed={s.accent === a.id} aria-label={a.label} title={a.label} onClick={() => s.setPrefs({ accent: a.id })} />)}</div>
          </Row>
          <Row label="Text and page size" hint="Makes everything bigger or smaller, like zooming in, without changing your browser.">
            <Choice<TextSize> label="Text size" value={s.textSize} onChange={(v) => s.setPrefs({ textSize: v })} options={[{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }, { value: 'xlarge', label: 'Extra large' }]} />
          </Row>
          <Row label="Animations" hint="Turn off the sliding and fading if it bothers you, or to save battery."><Choice<Motion> label="Animations" value={s.motion} onChange={(v) => s.setPrefs({ motion: v })} options={[{ value: 'system', label: 'Same as my device' }, { value: 'reduce', label: 'Reduce' }, { value: 'full', label: 'Full' }]} /></Row>
          <Row label="High contrast" hint="Darker lines and text, and a thicker focus outline."><Switch label="High contrast" checked={s.contrast} onChange={(v) => s.setPrefs({ contrast: v })} /></Row>
          <Row label="Standby screen" hint="After five minutes with no mouse, keys or touch, show the big turning rocket. Touch anything to come back."><Switch label="Standby screen" checked={s.standby} onChange={(v) => s.setPrefs({ standby: v })} /></Row>
        </>
      ),
    },
    {
      id: 'units', title: 'Units', blurb: 'How numbers are shown. Everything is calculated in metric inside, so nothing changes in the results.', keywords: 'metric imperial inches feet mph kmh knots celsius fahrenheit speed temperature',
      body: (
        <>
          <Row label="Measurements" hint="Millimetres, grams and metres, or inches, ounces and feet."><Choice label="Measurement system" value={s.units} onChange={(v) => s.setPrefs({ units: v })} options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]} /></Row>
          <Row label="Speeds" hint="Wind and rocket speed. “Automatic” follows the choice above (m/s or ft/s).">
            <Select value={s.speedUnit} onChange={(e) => s.setPrefs({ speedUnit: e.target.value as SpeedUnit })} aria-label="Speed unit">
              <option value="auto">Automatic</option><option value="ms">Metres per second (m/s)</option><option value="kmh">Kilometres per hour (km/h)</option><option value="mph">Miles per hour (mph)</option><option value="fts">Feet per second (ft/s)</option><option value="kn">Knots</option>
            </Select>
          </Row>
          <Row label="Temperature" hint="Used in the weather forecast."><Choice label="Temperature unit" value={s.tempUnit} onChange={(v) => s.setPrefs({ tempUnit: v })} options={[{ value: 'c', label: '°C' }, { value: 'f', label: '°F' }]} /></Row>
        </>
      ),
    },
    {
      id: 'launch', title: 'Launch site and conditions', blurb: 'The wind, rail and air that every prediction uses. A weather forecast you apply overrides the wind and air.', keywords: 'wind rail tilt shear altitude elevation temperature hot cold site latitude longitude location launch',
      body: (
        <>
          <NumberField label="Wind speed" tip="Wind 10 m (33 ft) up. Many clubs stop flying above 8 m/s (18 mph)." kind="wind" value={launch.windSpeed} max={25} onChange={(v) => launch.set({ windSpeed: v })} />
          <NumberField label="Launch tilt" tip="Angle of the launch rod from straight up. For real launches the NAR safety codes stop at 30°, or 20° for high-power rockets." kind="angle" value={launch.launchAngle} max={MAX_TILT} onChange={(v) => launch.set({ launchAngle: v })} />
          <Row label="Tilt direction" hint="Which way the launch rod leans. Leaning into the wind usually brings the rocket down closest to the pad."><TiltDirection value={launch.launchDirection} onChange={(v) => launch.set({ launchDirection: v })} tilt={launch.launchAngle} toward={toward} /></Row>
          <NumberField label="Rail length" tip="Length of the launch rod or rail." kind="length" value={launch.railLength} min={0.2} max={6} onChange={(v) => launch.set({ railLength: v })} />
          <Row label="Wind gets stronger with height" hint="On open ground the wind is stronger higher up. Off uses the same wind at every height, as OpenRocket does."><Switch label="Wind gets stronger with height" checked={launch.windShear} onChange={(v) => launch.set({ windShear: v })} /></Row>
          <PlainNumber label={`Height of the launch site above sea level (${imperial ? 'ft' : 'm'})`} tip="Thinner air at a high site means less drag, so rockets fly higher. A site at 1500 m (5000 ft) adds roughly 3 to 5% to the height." value={Math.round(imperial ? launch.siteAltitude * 3.28084 : launch.siteAltitude)} min={-400} max={5000} step={imperial ? 100 : 50} integer onChange={(v) => launch.set({ siteAltitude: imperial ? v / 3.28084 : v })} />
          <PlainNumber label={`Hotter or colder than a standard day (${s.tempUnit === 'c' ? '°C' : '°F'})`} tip="A standard day is 15 °C (59 °F) at sea level. Hot air is thinner: the rocket flies a little higher but the motor and chute behave as usual." value={Math.round(s.tempUnit === 'c' ? launch.tempOffset : launch.tempOffset * 1.8)} min={-40} max={40} integer onChange={(v) => launch.set({ tempOffset: s.tempUnit === 'c' ? v : v / 1.8 })} />
          <PlainNumber label="Launch site latitude" tip="North is positive. Used for the weather forecast and the landing-zone map." value={site.lat} step={0.01} min={-90} max={90} onChange={(v) => setSite({ ...site, lat: v })} />
          <PlainNumber label="Launch site longitude" tip="East is positive, so the Americas are negative." value={site.lon} step={0.01} min={-180} max={180} onChange={(v) => setSite({ ...site, lon: v })} />
          <div className="mc-actions"><button className="btn small" onClick={locate}>Use my location</button></div>
          {geoMsg && <p className="issue-inline warn" role="alert">{geoMsg}</p>}
        </>
      ),
    },
    {
      id: 'physics', title: 'Simulation', blurb: 'How cautious the flight simulator is about stability.', keywords: 'physics realistic ideal openrocket stability wobble tumble centre of pressure disturbance',
      body: (
        <Row label="Stability handling" hint={<>Barrowman’s stability number is only good to about half a caliber. <strong>Realistic</strong> (recommended) assumes the worst when a design is only just stable, so a rocket the app calls “will tumble” wobbles in the simulation. <strong>Ideal</strong> trusts the number exactly, as OpenRocket does: use it to compare results with OpenRocket. Designs with a margin of 1 or more fly the same either way.</>}>
          <Choice label="Stability handling" value={s.physics} onChange={(v) => s.setPrefs({ physics: v })} options={[{ value: 'realistic', label: 'Realistic' }, { value: 'ideal', label: 'Ideal (OpenRocket-style)' }]} />
        </Row>
      ),
    },
    {
      id: 'limits', title: 'Safety limits', blurb: 'The numbers the Design Doctor and the stability readout judge your design by. The standard values are the commonly quoted ones: change them only if your club or range uses different rules.', keywords: 'stability margin caliber flutter landing speed rail speed thrust to weight doctor warning limit threshold',
      body: (
        <>
          <PlainNumber label="Stability margin: lowest acceptable (calibers)" tip="Below this the design is “marginal”; below half of it, “unstable”. Standard: 1." value={th.minMargin} min={0.5} max={3} step={0.1} onChange={(v) => setTh({ minMargin: v })} />
          <PlainNumber label="Stability margin: highest before “very stable” (calibers)" tip="Above this the rocket turns hard into the wind. Standard: 2.5." value={th.maxMargin} min={1.5} max={6} step={0.1} onChange={(v) => setTh({ maxMargin: v })} />
          <PlainNumber label="Fin flutter margin (times)" tip="Flutter speed divided by the speed the rocket reaches. Standard: 1.5." value={th.minFlutter} min={1.1} max={4} step={0.1} onChange={(v) => setTh({ minFlutter: v })} />
          <PlainNumber label="Landing speed: warn above (m/s)" tip="Standard: 6 m/s (20 ft/s)." value={th.landingWarn} min={2} max={15} step={0.5} onChange={(v) => setTh({ landingWarn: v, landingDanger: Math.max(th.landingDanger, v + 0.5) })} />
          <PlainNumber label="Landing speed: danger above (m/s)" tip="Standard: 7 m/s (23 ft/s)." value={th.landingDanger} min={2.5} max={20} step={0.5} onChange={(v) => setTh({ landingDanger: Math.max(v, th.landingWarn + 0.5) })} />
          <PlainNumber label="Speed leaving the rail: at least (m/s)" tip="Fins need airflow to steer. Standard: 15 m/s (50 ft/s)." value={th.railMin} min={5} max={40} step={1} onChange={(v) => setTh({ railMin: v })} />
          <PlainNumber label="Strongest wind you launch in (m/s)" tip="Used for the launch-day verdict on the weather forecast and in the Ready to launch badge. Many clubs stop at 8 m/s (18 mph). Standard: 8." value={th.windLimit} min={2} max={20} step={0.5} onChange={(v) => setTh({ windLimit: v })} />
          <PlainNumber label="Thrust-to-weight: at least" tip="Standard: 5 to 1." value={th.twrMin} min={2} max={15} step={0.5} onChange={(v) => setTh({ twrMin: v })} />
          <div className="mc-actions"><button className="btn small" onClick={() => s.setPrefs({ thresholds: { ...DEFAULT_THRESHOLDS } })}>Back to the standard limits</button></div>
        </>
      ),
    },
    {
      id: 'playback', title: '3D and flight playback', blurb: 'The 3D editor view and the “Fly in 3D” screen.', keywords: 'countdown camera speed markers quality graphics performance 3d playback launch realistic realism sky night weather clouds fog stars lag slow',
      body: (
        <>
          <Row label="Count down before launch" hint="A 5, 4, 3, 2, 1 before liftoff in the 3D flight."><Switch label="Count down before launch" checked={player.countdownOn} onChange={(v) => player.setCountdownOn(v)} /></Row>
          <PlainNumber label="Countdown length (seconds)" tip="How many seconds the countdown runs. You can always skip it with the Space bar." value={player.countdownSeconds} min={1} max={30} integer onChange={(v) => player.setCountdownSeconds(v)} />
          <Row label="Starting camera" hint="Which view the 3D flight starts in. You can switch any time with keys 1 to 5."><Choice<CameraMode> label="Starting camera" value={s.defaultCamera} onChange={(v) => s.setPrefs({ defaultCamera: v })} options={[{ value: 'chase', label: 'Chase' }, { value: 'fixed', label: 'Ground' }, { value: 'onboard', label: 'Onboard' }, { value: 'orbit', label: 'Free' }]} /></Row>
          <Row label="Starting playback speed">
            <Select value={s.defaultSpeed} onChange={(e) => s.setPrefs({ defaultSpeed: Number(e.target.value) })} aria-label="Starting playback speed">{[0.25, 0.5, 1, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}</Select>
          </Row>
          <Row label="Show balance point and air-push point" hint="The black and orange balls on the 3D model in the editor."><Switch label="Show CG and CP markers in 3D" checked={s.showMarkers3D} onChange={(v) => s.setPrefs({ showMarkers3D: v })} /></Row>
          <Row label="Scenery: trees, mountains, lakes, birds, airliners and cars" hint="Everything in the flight view that is only there for looks. Turn it off for a plain green field and sky, or to help an older phone or laptop."><Switch label="Scenery: trees, mountains, lakes and birds" checked={s.sceneryExtras} onChange={(v) => s.setPrefs({ sceneryExtras: v })} /></Row>
          <Row label="Clear skies" hint="Hides clouds, fog, rain and snow in the 3D flight, whatever the forecast says. Only the picture changes: the wind and the flight stay the same."><Switch label="Clear skies" checked={s.clearSkies} onChange={(v) => s.setPrefs({ clearSkies: v })} /></Row>
          <RealismRow />
          <Row label="3D picture quality" hint="For the 3D model in the editor, and for shadows and flames in the flight. Lower is faster on older phones and laptops."><Choice<Quality> label="3D picture quality" value={s.quality} onChange={(v) => s.setPrefs({ quality: v })} options={[{ value: 'low', label: 'Fast' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'Sharp' }]} /></Row>
        </>
      ),
    },
    {
      id: 'workspace', title: 'Workspace', blurb: 'How the editor behaves.', keywords: 'beginner advanced autosave view tutorial tour default editor terms terminology apogee altitude cg cp center of pressure gravity jargon',
      body: (
        <>
          <Row label="Detail level" tour="detail-level" hint="Advanced shows wall thickness, materials, mass overrides and other expert fields."><Choice label="Detail level" value={s.advanced ? 'adv' : 'beg'} onChange={(v) => s.setPrefs({ advanced: v === 'adv' })} options={[{ value: 'beg', label: 'Beginner' }, { value: 'adv', label: 'Advanced' }]} /></Row>
          <Row label="Editor picture" hint="Side drawing or 3D model."><Choice<'2d' | '3d'> label="Editor picture" value={s.view} onChange={(v) => s.setPrefs({ view: v })} options={[{ value: '2d', label: 'Side view' }, { value: '3d', label: '3D' }]} /></Row>
          <Row label="Rocketry terms" hint="Plain words (height, balance point, where the air pushes) or the standard terms experienced flyers use (altitude, apogee, CG, CP, rail exit velocity, descent rate)."><Choice<'plain' | 'standard'> label="Rocketry terms" value={s.terms} onChange={(v) => s.setPrefs({ terms: v })} options={[{ value: 'plain', label: 'Plain words' }, { value: 'standard', label: 'Standard terms' }]} /></Row>
          <Row label="Save my design automatically" hint="Keeps your latest design in this browser as you work. If you turn it off, use Backup in the Data section to keep it."><Switch label="Save my design automatically" checked={s.autosave} onChange={(v) => s.setPrefs({ autosave: v })} /></Row>
          <Row label="Keep the nose and body the same width" hint="When you change the width of one body tube or cone, the parts joined to it that were the same width follow, so the rocket stays one smooth shape. A transition keeps its other end."><Switch label="Keep the nose and body the same width" checked={s.linkWidths} onChange={(v) => s.setPrefs({ linkWidths: v })} /></Row>
          <Row label="Tutorial" hint="The guided tour of the editor."><button className="btn" onClick={() => { go('editor'); setTimeout(() => useTour.getState().start(), 400); }}>Start the tutorial</button></Row>
        </>
      ),
    },
    {
      id: 'events', title: 'Events', blurb: 'Limited-time modes. Off unless you turn them on.', keywords: 'event nasa space apps challenge mission mode mars moon game play seasonal',
      body: (
        <Row label="NASA Space Apps Challenge 2026" hint={<>A game mode: pick a NASA-style mission on Earth, Mars or the Moon, build a rocket to a budget and a payload, and get a score and a rank. It adds a switch to the top bar and a mission checklist to the editor. Turn it off any time to get the plain designer back. The page reloads when you change this; your designs are kept.{eventOverride(location.search, location.hash) ? ' (The web address currently forces this on or off.)' : ''}</>}>
          <Switch label="NASA Space Apps Challenge 2026" checked={nasaEventEnabled()} onChange={(v) => { setEventPref(v); const url = new URL(location.href); url.searchParams.delete('event'); url.hash = '#/editor'; history.replaceState(null, '', url.toString()); location.reload(); }} />
        </Row>
      ),
    },
    {
      id: 'experimental', title: 'Experimental', blurb: 'Things that are not finished or not trustworthy yet. Off unless you turn them on.', keywords: 'experimental no limits unlimited huge giant big size height width length maximum range clamp motor build custom own casing thrust impulse burn',
      body: (
        <>
        <Row label="No size limits" hint="Lifts the maximum on every number you can type: lengths, widths, weights, fin spans, wind, rail length, delays and more can be as big as you like (up to a million metres or kilograms; counts up to 500). Only a few things keep a ceiling because the maths breaks past it: launch tilt stays under 90°, and a nose cone's shape number stays between 0 and 2. Normally they stop at generous real-world values so a typo cannot ruin a design. The numbers for rockets far outside real ones do not mean much, and very large designs may be slow to draw."><Switch label="No size limits" checked={s.noLimits} onChange={(v) => s.setPrefs({ noLimits: v })} /></Row>
        <Row label="Build your own motor" hint="Describe a motor by its casing size, weights and thrust, then fly it in the simulator. It is a what-if for study: not a certified motor, and Trajectory can’t tell whether a real casing would hold."><Switch label="Build your own motor" checked={s.motorBuilder} onChange={(v) => s.setPrefs({ motorBuilder: v })} /></Row>
        {s.motorBuilder && <MotorBuilder />}
        </>
      ),
    },
    ...(authShown ? [{ id: 'account', title: 'Account', blurb: 'Optional. Keeps your saved rockets with you on any computer.', keywords: 'account sign in sign up log in login google github email password sync cloud sign out delete privacy', body: <AccountSection /> }] : []),
    { id: 'data', title: 'Your data', blurb: authConfigured ? 'What you make is stored in this browser. Saved rockets are also kept with your account if you sign in.' : 'Trajectory has no accounts. Everything you make is stored in this browser on this device.', keywords: 'export import backup restore download delete reset clear storage save share update updates version new install upgrade app offline', body: <DataSection /> },
    {
      id: 'shortcuts', title: 'Keyboard shortcuts', blurb: 'Press ? anywhere to see this list.', keywords: 'keyboard keys hotkeys shortcuts ctrl command',
      body: (
        <>
          {SHORTCUTS.map((g) => (
            <div key={g.group}>
              <h3 className="sub">{g.group}</h3>
              <dl className="keys">{g.rows.map(([alts, d]) => (
                <div key={d}><dt>{alts.map((combo, i) => <span key={combo.join('+')}>{i > 0 && <span className="muted small"> or </span>}{combo.map((k, j) => <span key={k}>{j > 0 && '+'}<kbd>{k}</kbd></span>)}</span>)}</dt><dd>{d}</dd></div>
              ))}</dl>
            </div>
          ))}
          <dl className="keys"><div><dt><kbd>Ctrl</kbd>+<kbd>,</kbd></dt><dd>Open this page</dd></div></dl>
        </>
      ),
    },
    {
      id: 'about', title: 'About and sources', blurb: 'Where the numbers come from, and what they are worth.', keywords: 'about credits award nasa github source code sources thrustcurve open-meteo openrocket validation version help licence license safety',
      body: (
        <div className="about">
          <p><strong>Trajectory</strong> is a model and high-power rocket designer and flight simulator that runs in your browser. Nothing you make leaves your device, except a weather request when you ask for a forecast, and requests for map pictures of a place you choose.</p>
          <p><button className="btn small" onClick={() => useUI.getState().go('validation')}>How it’s checked: the OpenRocket comparison, the maths and what is not modelled</button></p>
          <p><button className="btn small" onClick={() => useUI.getState().go('about')}>About</button> <button className="btn small" onClick={() => useUI.getState().go('faq')}>Questions and answers</button> <button className="btn small" onClick={() => useUI.getState().go('feedback')}>Send feedback</button></p>
          <p><strong>Created by Alex Daniel Manoj</strong>, a student at Cypress Woods High School. Contact: <a href="mailto:alexdmanoj@gmail.com">alexdmanoj@gmail.com</a>.</p>
          <p><strong>Award:</strong> Houston Local Award for Best Use of Storytelling, NASA Space Apps Challenge 2026.</p>
          <p><a href="https://github.com/alexdmanoj/trajectory" target="_blank" rel="noreferrer">Source code on GitHub</a> (GPL-3.0).</p>
          <ul>
            <li><strong>Motors:</strong> {MOTORS.length} motors with published thrust curves from <a href="https://www.thrustcurve.org/" target="_blank" rel="noreferrer">ThrustCurve.org</a> (fetched {MOTOR_SOURCE.fetched}).</li>
            <li><strong>Weather:</strong> forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0). They are computer-model estimates for a grid several kilometres wide, not measurements at your pad.</li>
            <li><strong>Maps:</strong> © OpenStreetMap contributors; satellite and aerial pictures from the USGS National Map (USDA, USGS) in the United States, and from Esri elsewhere. Buildings in the 3D flight from OpenFreeMap (© OpenMapTiles, data from OpenStreetMap), and hills from <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Terrain Tiles</a>. Place search from Open-Meteo.com with GeoNames data.</li>
            <li><strong>Physics:</strong> Barrowman stability, a drag build-up from published sources, a 3-DOF flight simulation. Checked against OpenRocket 24.12 on 14 of its example designs: apogee within 5% on all 19 single-stage flights (median error 0.8%) and on 30 of 32 flights with stages, boosters, pods and clusters (median error 0.8%). Also checked the other way: 122 designs made here, exported and flown by OpenRocket itself (weight median 0.00%, apogee median 0.3%, all 122 within 5%). <strong>Not checked against real flights.</strong></li>
            <li><strong>Brand names</strong> belong to their owners and are used only to identify compatible parts.</li>
          </ul>
          <p className="muted"><strong>Safety first.</strong> Everything here is an estimate. Follow the NAR and Tripoli (TRA) safety codes, use a clear launch area, and keep spectators at the safe distance for your motor.</p>
        </div>
      ),
    },
  ], [s, launch, site, player, go, th, imperial, geoMsg]);

  const previous = useUI((u) => u.previous);
  const back = previous === 'settings' ? 'editor' : previous;

  const q = query.trim().toLowerCase();
  const shown = q ? sections.filter((x) => q.split(/\s+/).every((w) => `${x.title} ${x.blurb} ${x.keywords}`.toLowerCase().includes(w))) : sections;

  return (
    <div className="settings">
      <header className="settings-top">
        <button className="btn" onClick={() => go(back)}>← {BACK_LABEL[back]}</button>
        <h1>Settings</h1>
        <input type="search" className="settings-search" placeholder="Search settings (e.g. text size, wind, backup)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search settings" />
      </header>
      <div className="settings-body">
        <nav className="settings-nav" aria-label="Settings sections">
          {sections.map((x) => <a key={x.id} href={`#/settings`} onClick={(e) => { e.preventDefault(); document.getElementById(`set-${x.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{x.title}</a>)}
        </nav>
        <main className="settings-main">
          {shown.length === 0 && <p className="muted">No settings match “{query}”. Try a shorter word, like “text” or “wind”.</p>}
          {shown.map((x) => (
            <section key={x.id} id={`set-${x.id}`} className="set-section" aria-labelledby={`set-h-${x.id}`}>
              <h2 id={`set-h-${x.id}`}>{x.title}</h2>
              <p className="set-blurb">{x.blurb}</p>
              <div className="set-card">{x.body}</div>
            </section>
          ))}
        </main>
      </div>
    </div>
  );
}
