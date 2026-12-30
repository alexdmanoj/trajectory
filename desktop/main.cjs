/**
 * Trajectory for Windows and Mac: the same app as the website, in its own window, with every file on the computer.
 *
 * The files are served by a small web server inside the app, at http://localhost:47821, which only this computer can reach.
 * A real web address is what lets sign-in work (Firebase accepts localhost, and the Google / GitHub window can report back),
 * and the page behaves just like the website: saved rockets and settings are kept, background workers start, routing works.
 * Versions 0.1.0 and 0.1.1 served the files under app://trajectory/ instead; what they saved is copied over once.
 * Links to other sites (OpenRocket, the GitHub page, an email address) open in the person's own browser.
 *
 * Google won't let anyone sign in inside an app's own window, so signing in with Google or GitHub happens in the person's
 * own browser: the app opens its sign-in page there with a one-time code, and that page hands the result back to this
 * server, which passes it to the app's window. Only a page from this server holding the current code is listened to.
 */
const { app, BrowserWindow, Menu, ipcMain, net, protocol, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { keepShortcutIcon, shortcutFolders } = require('./shortcutIcon.cjs');

const ROOT = path.join(__dirname, 'app');
/** The first free one is used. The saved rockets belong to the address, so the first is kept whenever it is free. */
const PORTS = [47821, 47822, 47823, 47824, 47825];
/** Firebase's sign-in pages for this project: the only pop-up window the app opens itself. */
const AUTH_HOST = 'trajectory-63aed.firebaseapp.com';
const REPO = 'alexdmanoj/trajectory';
const MAC = process.platform === 'darwin';
const MAC_DOWNLOAD = `https://github.com/${REPO}/releases/latest/download/Trajectory-mac.dmg`;

let origin = '';
/** @type {BrowserWindow | null} */
let main = null;

// the old app:// address, kept only so what 0.1.0 and 0.1.1 saved there can be read and moved
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);

// Google turns away sign-in from windows that name themselves as an embedded app, so the windows give the plain Chrome name
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|trajectory-desktop|Trajectory)\/\S+/g, '');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};

/** Hands out the app's own files, and nothing outside its folder, only to this computer, and only to pages that call it localhost. */
function serve(req, res) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (host !== 'localhost' && host !== '127.0.0.1') { res.writeHead(403); res.end(); return; } // another site can't reach in by renaming itself
  let rel;
  try { rel = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname); } catch { res.writeHead(400); res.end(); return; }
  if (rel === '/__signin' && req.method === 'POST') { receiveSignIn(req, res); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  if (rel === '/__blank') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>Trajectory</title>'); return; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(404); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size,
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- signing in through the person's own browser ---------- */

/** The sign-in now waiting in the browser: its one-time code, which way, and who to tell. At most one at a time. */
let handoff = null;

function finishHandoff(result) {
  if (!handoff) return;
  const h = handoff;
  handoff = null;
  clearTimeout(h.timer);
  h.done(result);
}

const sameCode = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const token = (v) => (typeof v === 'string' && v.length > 0 && v.length < 8192 ? v : undefined);

/** The browser page's answer: the provider's tokens, sent from this server's own page with the current code. */
function receiveSignIn(req, res) {
  const answer = (status, ok) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok })); };
  // only the app's own sign-in page: another website open in the browser can't post here
  if (req.headers.origin !== origin || !String(req.headers['content-type'] || '').startsWith('application/json')) { answer(403, false); return; }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => { body += chunk; if (body.length > 65536) req.destroy(); });
  req.on('end', () => {
    let msg;
    try { msg = JSON.parse(body); } catch { answer(400, false); return; }
    if (!handoff || !msg || msg.provider !== handoff.provider || !sameCode(msg.code, handoff.code)) { answer(410, false); return; } // old, used or made up
    const result = { idToken: token(msg.idToken), accessToken: token(msg.accessToken) };
    if (!result.idToken && !result.accessToken) { answer(400, false); return; }
    finishHandoff(result);
    answer(200, true);
    if (main) { if (main.isMinimized()) main.restore(); main.show(); main.focus(); } // back to the app, now signed in
  });
}

const listen = (port, host) => new Promise((resolve, reject) => {
  const server = http.createServer(serve);
  server.once('error', reject);
  server.listen(port, host, () => resolve(server));
});

async function startServer() {
  for (const port of PORTS) {
    try {
      await listen(port, '127.0.0.1');
      await listen(port, '::1').catch(() => {}); // localhost can mean either; without IPv6 the first is enough
      return `http://localhost:${port}`;
    } catch { /* taken: try the next */ }
  }
  throw new Error('No free port for Trajectory\'s files.');
}

/** Copies what 0.1.0 and 0.1.1 saved (rockets, settings) to the new address, once. Nothing already saved there is replaced. */
async function moveOldSaves() {
  const done = path.join(app.getPath('userData'), 'saves-moved-to-localhost');
  if (fs.existsSync(done)) return;
  protocol.handle('app', () => new Response('<!doctype html><title>Trajectory</title>', { headers: { 'Content-Type': 'text/html' } }));
  const hidden = () => new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  let saved = {};
  const reader = hidden();
  try {
    await reader.loadURL('app://trajectory/blank');
    saved = await reader.webContents.executeJavaScript('Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))');
  } catch { saved = {}; }
  reader.destroy();
  if (saved && Object.keys(saved).length) {
    const writer = hidden();
    try {
      await writer.loadURL(`${origin}/__blank`);
      await writer.webContents.executeJavaScript(`(() => { const d = ${JSON.stringify(saved)}; for (const k of Object.keys(d)) if (localStorage.getItem(k) === null) localStorage.setItem(k, d[k]); })()`);
    } catch { /* leave them where they are; the next start tries again */ writer.destroy(); return; }
    writer.destroy();
  }
  fs.writeFileSync(done, new Date().toISOString());
}

const outside = (url) => /^(https?:|mailto:)/i.test(url) && !url.startsWith(`${origin}/`);
const isSignIn = (url) => { try { return new URL(url).host === AUTH_HOST; } catch { return url === '' || url === 'about:blank'; } };

/* ---------- updates ---------- */

/** What the app knows about a newer version, as shown in Settings and the banner. */
let update = { status: 'idle' };
function setUpdate(next) {
  update = { ...next };
  if (main && !main.isDestroyed()) main.webContents.send('update-state', update);
}
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
};

/** Windows: electron-updater fetches the new installer from the GitHub release in the background and runs it when asked. */
let winUpdater = null;
function windowsUpdater() {
  if (winUpdater) return winUpdater;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false; // only when the person says so
  autoUpdater.on('checking-for-update', () => setUpdate({ status: 'checking' }));
  autoUpdater.on('update-not-available', () => setUpdate({ status: 'none', version: app.getVersion() }));
  autoUpdater.on('update-available', (info) => setUpdate({ status: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => setUpdate({ status: 'downloading', version: update.version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => setUpdate({ status: 'ready', version: info.version }));
  autoUpdater.on('error', (e) => setUpdate({ status: 'error', message: friendly(e) }));
  winUpdater = autoUpdater;
  return autoUpdater;
}
const friendly = (e) => (/ENOTFOUND|ERR_INTERNET|ERR_NAME|ETIMEDOUT|ECONNRESET|network/i.test(String(e && e.message)) ? 'No internet connection.' : 'The update check did not work. Try again later.');

/** Mac: the app is not signed by Apple, so it can't replace itself. It says when there is a new version and opens the download. */
async function macCheck() {
  setUpdate({ status: 'checking' });
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const latest = String((await res.json()).tag_name || '').replace(/^v/, '');
    if (latest && newer(latest, app.getVersion())) setUpdate({ status: 'available', version: latest });
    else setUpdate({ status: 'none', version: app.getVersion() });
  } catch (e) { setUpdate({ status: 'error', message: friendly(e) }); }
}

function checkForUpdates() {
  if (!app.isPackaged) { setUpdate({ status: 'none', version: app.getVersion() }); return; }
  if (update.status === 'checking' || update.status === 'downloading' || update.status === 'ready') return;
  if (MAC) void macCheck();
  else windowsUpdater().checkForUpdates().catch((e) => setUpdate({ status: 'error', message: friendly(e) }));
}

function installUpdate() {
  if (MAC && update.status === 'available') { void shell.openExternal(MAC_DOWNLOAD); return; }
  if (!MAC && update.status === 'ready') windowsUpdater().quitAndInstall(true, true); // quietly, then open the new version
}

/** Only the app's own page may ask about updates. */
const fromApp = (e) => Boolean(origin) && String(e.senderFrame && e.senderFrame.url).startsWith(`${origin}/`);
ipcMain.handle('app-info', (e) => (fromApp(e) ? { version: app.getVersion(), platform: process.platform } : null));
ipcMain.handle('update-state', (e) => (fromApp(e) ? update : null));
ipcMain.handle('update-check', (e) => { if (fromApp(e)) checkForUpdates(); return update; });
ipcMain.handle('update-install', (e) => { if (fromApp(e)) installUpdate(); });
/** Opens the sign-in page in the person's own browser and answers once they finish there, or with nothing if they don't. */
ipcMain.handle('browser-signin', (e, provider) => {
  if (!fromApp(e) || (provider !== 'google' && provider !== 'github')) return null;
  finishHandoff(null); // a newer try replaces one left waiting
  const code = crypto.randomBytes(24).toString('hex');
  return new Promise((resolve) => {
    handoff = { code, provider, done: resolve, timer: setTimeout(() => finishHandoff(null), 15 * 60 * 1000) };
    void shell.openExternal(`${origin}/index.html#/desktop-signin?with=${provider}&code=${code}`);
  });
});
ipcMain.handle('browser-signin-cancel', (e) => { if (fromApp(e)) finishHandoff(null); });

/* ---------- the window ---------- */

function openWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    title: 'Trajectory',
    backgroundColor: '#070b14',
    icon: MAC ? undefined : path.join(__dirname, 'icon.ico'),
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // The sign-in window (Google or GitHub, through Firebase) opens inside the app so it can hand the sign-in back.
  // Every other new window or outside link goes to the person's own browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSignIn(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: {
        width: 520, height: 700, parent: win, title: 'Sign in to Trajectory', autoHideMenuBar: true, backgroundColor: '#ffffff',
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
      } };
    }
    if (outside(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child) => {
    child.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(`${origin}/`)) return;
    e.preventDefault();
    if (outside(url)) void shell.openExternal(url);
  });
  // F5 and Ctrl+R reload, F11 goes full screen, Ctrl+Shift+I opens the developer tools (Windows has no menu bar to hold them)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || MAC) return;
    const key = input.key.toLowerCase();
    if (input.key === 'F5' || (input.control && !input.shift && key === 'r')) { e.preventDefault(); win.webContents.reload(); }
    else if (input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (input.control && input.shift && key === 'i') { e.preventDefault(); win.webContents.toggleDevTools(); }
  });
  void win.loadURL(`${origin}/index.html`);
  return win;
}

/** On a Mac the menu bar carries Quit, copy and paste, and full screen, so it keeps a short standard one. */
function setMenu() {
  if (!MAC) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
}

// The same id as the installer's shortcuts (appId in package.json), so Windows matches the running window to the
// Start menu and desktop shortcuts and shows the Trajectory icon on the taskbar instead of a blank one.
if (process.platform === 'win32') app.setAppUserModelId('app.trajectory.rocketsim');

/** Point the shortcuts at an icon that updates don't remove (see shortcutIcon.cjs). Only the installed app has any. */
function fixShortcutIcons() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    keepShortcutIcon({
      source: path.join(__dirname, 'icon.ico'), dataFolder: app.getPath('userData'), program: process.execPath,
      folders: shortcutFolders(app.getPath('appData'), app.getPath('desktop')), shell,
    });
  } catch { /* only a picture: never keep the app from opening */ }
}

// one copy at a time: opening it again brings the open window forward
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (main) { if (main.isMinimized()) main.restore(); main.focus(); } });
  app.whenReady().then(async () => {
    setMenu();
    origin = await startServer();
    await moveOldSaves();
    main = openWindow();
    fixShortcutIcons();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) main = openWindow(); });
    setTimeout(checkForUpdates, 6000); // a quiet look for a newer version a few seconds after opening
  });
  // only once the main window has opened: the hidden windows that move old saves open and close before it
  app.on('window-all-closed', () => { if (main) app.quit(); });
}
