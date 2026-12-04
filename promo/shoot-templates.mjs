// Second pass of feature screenshots: OpenRocket import, a staged flight, Analyze, a finished landing zone, a forecast, templates.
// Fresh headless Chrome profile. Needs the dev server on :5173. Usage: node promo/shoot-base3.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-b4-'));
const dl = mkdtempSync(join(tmpdir(), 'shoot-b4-dl-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9338', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => { try { ws.close(); } catch {} chrome.kill(); process.exit(0); };
setTimeout(() => { console.log('timeout: stopping'); done(); }, 240000);
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9338/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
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

// 4. templates page
await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/templates' }); await sleep(4500);
await shot('l-templates');
done();
