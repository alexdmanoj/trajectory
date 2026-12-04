// Screenshots of every major feature of base Trajectory for the commercial (fresh headless Chrome profile; the real browser's data is untouched).
// Needs the dev server on :5173. Usage: node promo/shoot-base2.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-b2-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9336', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9336/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const click = (text, sel = 'button') => ev(`(() => { const b = [...document.querySelectorAll('${sel}')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (b) { b.click(); return true; } return false; })()`);
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('saved', name); };
const esc = async () => { await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); [...document.querySelectorAll('.modal button')].find((b) => /^Close/.test(b.textContent.trim()))?.click()`); await sleep(700); };
const tool = async (group, item, wait = 2500) => { await click(group); await sleep(500); const ok = await click(item, '.menu button, [role=menuitem], button'); console.log(item, ok); await sleep(wait); };
const goHome = async (q = '?event=off') => { await send('Page.navigate', { url: `http://localhost:5173/${q}#/` }); await sleep(3000); await ev(`[...document.querySelectorAll('button')].find((b) => /Skip intro/i.test(b.textContent))?.click()`); await sleep(1500); };

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
await goHome();
await shot('a-home');
console.log('import', await click('Import from OpenRocket')); await sleep(1500);
await shot('b-import'); await esc();

// two-stage rocket: the staging example
await ev(`window.scrollTo(0, 0)`);
console.log('two-stage', await ev(`(() => { const b = [...document.querySelectorAll('button')].find((h) => h.textContent.startsWith('Two-stage rocket')); b?.click(); return !!b; })()`));
await sleep(3500);
await ev(`document.querySelector('.tour-card button')?.click()`);
await click('3D'); await sleep(3500);
await shot('c-staged-3d');
await click('Side view'); await sleep(800);
await shot('c-staged-side');
// advanced settings on a part
await click('Advanced'); await sleep(600);
await ev(`[...document.querySelectorAll('.tree-row')].find((r) => /Fin set|Booster|Body tube/.test(r.textContent))?.click()`); await sleep(1000);
await shot('d-advanced');
// fly the staged rocket and catch separation
console.log('fly', await click('Fly in 3D')); await sleep(2500);
await ev(`[...document.querySelectorAll('button')].find((b) => /Skip countdown/.test(b.textContent))?.click()`); await sleep(1800);
await ev(`[...document.querySelectorAll('button')].find((b) => /^.?\\s*Play/.test(b.textContent.trim()))?.click()`); await sleep(3500);
await shot('e-staged-flight');
await click('Chase'); await sleep(300); await click('Onboard'); await sleep(2500); await shot('e-onboard');
await esc(); await sleep(800); await click('Exit'); await sleep(1500);

// analysis tools
await tool('Analyze', 'Landing zone', 1500);
await ev(`[...document.querySelectorAll('.modal button')].find((b) => /^(Run|Start|Fly)/.test(b.textContent.trim()))?.click()`); await sleep(12000);
await shot('f-landing'); await esc();
await tool('Analyze', 'Weather forecast', 5000); await shot('g-weather'); await esc();
await tool('Analyze', 'Tune and compare', 2500); await shot('h-tune');
await ev(`[...document.querySelectorAll('.modal button, .modal [role=tab]')].find((b) => /Find a motor|Motor/.test(b.textContent.trim()))?.click()`); await sleep(1500); await shot('h-tune2'); await esc();
await tool('Analyze', 'Analyze', 3000); await shot('i-analyze');
await ev(`[...document.querySelectorAll('.modal button, .modal [role=tab]')].find((b) => /Drag/.test(b.textContent.trim()))?.click()`); await sleep(1500); await shot('i-drag'); await esc();
await tool('Build', 'Build sheet', 2500); await shot('j-build'); await esc();
await tool('Build', 'How to build', 2500); await shot('j-howto'); await esc();
await tool('File', 'Copy a share link', 800); await shot('k-file'); await esc();

await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/templates' }); await sleep(4000);
await shot('l-templates');
ws.close(); chrome.kill();
process.exit(0);
