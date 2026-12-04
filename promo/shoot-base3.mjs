// Second pass of feature screenshots: OpenRocket import, a staged flight, Analyze, a finished landing zone, a forecast, templates.
// Fresh headless Chrome profile. Needs the dev server on :5173. Usage: node promo/shoot-base3.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-b3-'));
const dl = mkdtempSync(join(tmpdir(), 'shoot-b3-dl-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9337', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => { try { ws.close(); } catch {} chrome.kill(); process.exit(0); };
setTimeout(() => { console.log('timeout: stopping'); done(); }, 240000);
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9337/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const clickIn = (text, sel = 'button') => ev(`(() => { const b = [...document.querySelectorAll('${sel}')].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (b) { b.click(); return true; } return false; })()`);
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('saved', name); };
const closeModal = async () => { await ev(`[...document.querySelectorAll('button')].find((b) => /^Close$/.test(b.textContent.trim()))?.click()`); await sleep(600); };
const goHome = async () => { await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/' }); await sleep(3000); await ev(`[...document.querySelectorAll('button')].find((b) => /Skip intro/i.test(b.textContent))?.click()`); await sleep(1500); };
const openStarter = async (name) => { console.log('starter', name, await ev(`(() => { const b = [...document.querySelectorAll('button')].find((h) => h.textContent.startsWith(${JSON.stringify(name)})); b?.click(); return !!b; })()`)); await sleep(3500); await ev(`document.querySelector('.tour-card button')?.click()`); };
// open a top-bar menu (Analyze / Build / File) and click an item inside the menu that opened
const menu = async (group, item) => {
  await clickIn(group + ' ▾'); await sleep(500);
  const r = await ev(`(() => { const items = [...document.querySelectorAll('[role=menu] button, [role=menuitem], .menu button, .menu-item')]; const b = items.find((x) => x.textContent.trim().startsWith(${JSON.stringify(item)})); if (b) { b.click(); return 'ok'; } return 'no item; seen: ' + items.map((x) => x.textContent.trim().slice(0, 20)).join(' | '); })()`);
  console.log(group, '>', item, r);
};

await send('Page.enable'); await send('DOM.enable');
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });

// 1. make a real .ork with the app's own exporter, then import it back through the OpenRocket import dialog
await goHome();
await openStarter('Two-stage rocket');
await menu('File', 'Export for OpenRocket'); await sleep(2500);
const ork = readdirSync(dl).find((f) => f.endsWith('.ork'));
console.log('exported', ork);
await goHome();
if (ork) {
  const doc = await send('DOM.getDocument', { depth: -1 });
  const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: 'input[aria-label="Choose an OpenRocket file"]' });
  await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [join(dl, ork)] });
  await sleep(2500);
  await shot('b-import');
  await clickIn('Open'); await sleep(3000);
  await ev(`document.querySelector('.tour-card button')?.click()`);
}

// 2. staged flight in 3D, then the onboard camera
await goHome();
await openStarter('Two-stage rocket');
console.log('fly', await clickIn('Fly in 3D')); await sleep(2500);
await ev(`[...document.querySelectorAll('button')].find((b) => /Skip countdown/.test(b.textContent))?.click()`); await sleep(1200);
await ev(`[...document.querySelectorAll('button')].find((b) => /Play/.test(b.textContent.trim()) && b.textContent.trim().length < 12)?.click()`);
await sleep(2600); await shot('e-staged-flight');
await sleep(2200); await shot('e-staged-flight2');
await clickIn('Onboard'); await sleep(1800); await shot('e-onboard');
await clickIn('Ground'); await sleep(1800); await shot('e-ground');
await clickIn('Exit'); await sleep(1500);

// 3. Analyze (drag curve), landing zone run to the end, weather forecast
await menu('Analyze', 'Analyze'); await sleep(2500); await shot('i-analyze');
console.log('drag tab', await ev(`(() => { const b = [...document.querySelectorAll('[role=tab], .modal button')].find((x) => /drag/i.test(x.textContent)); b?.click(); return b?.textContent; })()`));
await sleep(1500); await shot('i-drag');
console.log('graph tab', await ev(`(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => /graph|flight/i.test(x.textContent)); b?.click(); return b?.textContent; })()`));
await sleep(1500); await shot('i-graph');
await closeModal();
await menu('Analyze', 'Landing zone'); await sleep(1500);
await ev(`[...document.querySelectorAll('button')].find((b) => /^(Run|Start|Fly)/.test(b.textContent.trim()))?.click()`);
for (let i = 0; i < 40; i++) { const busy = await ev(`/Stop/.test([...document.querySelectorAll('button')].map((b) => b.textContent).join(' '))`); if (!busy) break; await sleep(1000); }
await sleep(4000); await shot('f-landing'); await closeModal();
await menu('Analyze', 'Weather forecast'); await sleep(1200);
await clickIn('Get forecast'); await sleep(7000); await shot('g-weather'); await closeModal();

// 4. templates page
await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/templates' }); await sleep(4500);
await shot('l-templates');
done();
