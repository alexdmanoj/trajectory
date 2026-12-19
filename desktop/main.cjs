/**
 * Trajectory for Windows: the same app as the website, in its own window, with every file on the computer.
 *
 * The files are served under app://trajectory/ rather than file://, so the page behaves like the website does:
 * its saved rockets and settings are kept, its background workers start, and the address routing works.
 * Links to other sites (OpenRocket, the GitHub page, an email address) open in the person's own browser.
 */
const { app, BrowserWindow, Menu, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, 'app');
const HOME = 'app://trajectory/index.html';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

/** Hands out the app's own files, and nothing outside its folder. */
function serveFiles() {
  protocol.handle('app', (request) => {
    let rel = decodeURIComponent(new URL(request.url).pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

const outside = (url) => /^(https?:|mailto:)/i.test(url);

function openWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    title: 'Trajectory',
    backgroundColor: '#070b14',
    icon: path.join(__dirname, 'icon.ico'),
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // new windows and outside links go to the person's browser; the app itself never leaves its own files
  win.webContents.setWindowOpenHandler(({ url }) => { if (outside(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('app://trajectory/')) return;
    e.preventDefault();
    if (outside(url)) void shell.openExternal(url);
  });
  // F5 and Ctrl+R reload, F11 goes full screen, Ctrl+Shift+I opens the developer tools (there is no menu bar to hold them)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    if (input.key === 'F5' || (input.control && !input.shift && key === 'r')) { e.preventDefault(); win.webContents.reload(); }
    else if (input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (input.control && input.shift && key === 'i') { e.preventDefault(); win.webContents.toggleDevTools(); }
  });
  void win.loadURL(HOME);
  return win;
}

// The same id as the installer's shortcuts (appId in package.json), so Windows matches the running window to the
// Start menu and desktop shortcuts and shows the Trajectory icon on the taskbar instead of a blank one.
app.setAppUserModelId('app.trajectory.rocketsim');

// one copy at a time: opening it again brings the open window forward
if (!app.requestSingleInstanceLock()) app.quit();
else {
  let main = null;
  app.on('second-instance', () => { if (main) { if (main.isMinimized()) main.restore(); main.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    serveFiles();
    main = openWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) main = openWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
