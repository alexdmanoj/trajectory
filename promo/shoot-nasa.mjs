// Takes the screenshots for the NASA Space Apps demo video, in a fresh headless Chrome profile (nothing of the real browser's saved data is touched).
// Needs the dev server on :5173. Usage: node promo/shoot-nasa.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-nasa-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9334/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const click = (text, sel = 'button') => ev(`(() => { const b = [...document.querySelectorAll('${sel}')].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (b) { b.click(); return true; } return false; })()`);
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('saved', name); };
const pick = async (mission) => {
  await ev(`document.querySelector('.nasa-panel [aria-label="Mission"]')?.click()`); await sleep(400);
  console.log('pick', mission, await ev(`(() => { const o = [...document.querySelectorAll('[role="option"]')].find((x) => x.textContent.includes('Mission ${mission}')); o?.click(); return !!o; })()`));
  await sleep(700);
};
const seek = (frac) => ev(`(() => { const i = document.querySelector('input[aria-label="Flight time"]'); if (!i) return false; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, String(Number(i.max) * ${frac})); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const fly = async () => {
  console.log('fly', await click('Fly mission', '.nasa-panel button'));
  await sleep(2500);
  await ev(`[...document.querySelectorAll('button')].find((b) => /Skip countdown/.test(b.textContent))?.click()`);
  await sleep(4500);
};

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
await send('Page.navigate', { url: 'http://localhost:5173/?event=nasa#/editor' });
await sleep(4500);
await shot('01-welcome');

console.log('launch', await click('Launch NASA Mission'));
await sleep(1200);
await ev(`document.querySelector('.nasa-tour .tour-nav button.primary')?.click()`); await sleep(300);
await ev(`document.querySelector('.nasa-tour .tour-nav button.primary')?.click()`); await sleep(300);
await ev(`document.querySelector('.nasa-tour .tour-nav button.primary')?.click()`); await sleep(900);
await shot('02-tour');
await ev(`document.querySelector('.nasa-tour .tour-nav .link')?.click()`); await sleep(800);

await pick(1);
await shot('03-mission1-default');
console.log('ready', await click('Load ready-made', '.nasa-panel button'));
await sleep(2500);
await shot('04-mission1-ready');

await pick(3);
await click('Load ready-made', '.nasa-panel button'); await sleep(2500);
await shot('05-mars-panel');
await fly();
await seek(0.3); await sleep(1500);
await shot('06-mars-flight');
await seek(1); await sleep(1500);
await shot('07-mars-debrief');
await ev(`[...document.querySelectorAll('.nasa-debrief button')].find((b) => /Back to the editor/.test(b.textContent))?.click()`); await sleep(1500);

await pick(4);
await click('Load ready-made', '.nasa-panel button'); await sleep(2500);
await fly();
await seek(0.5); await sleep(1500);
await shot('08-moon-flight');
await seek(1); await sleep(1500);
await shot('09-moon-debrief');
await ev(`[...document.querySelectorAll('.nasa-debrief button')].find((b) => /Back to the editor/.test(b.textContent))?.click()`); await sleep(1500);

await click('Standard Designer', '.nasa-badge button'); await sleep(2500);
await shot('10-standard');
ws.close(); chrome.kill();
process.exit(0);
