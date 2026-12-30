/**
 * Keeps the Trajectory logo on the Windows taskbar through updates.
 *
 * The installer's shortcuts take their picture from Trajectory.exe. An update removes that file for a moment, and if
 * Windows looks just then it remembers a blank page for it, and goes on showing that after the program is back. So the
 * app keeps a copy of its icon in its data folder, which updates leave alone, and points its own shortcuts there.
 * The file is named after its contents: a new logo gets a new name, so Windows can't go on showing the old one.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/**
 * @param {{ source: string, dataFolder: string, program: string, folders: string[],
 *   shell: Pick<import('electron').Shell, 'readShortcutLink' | 'writeShortcutLink'> }} o
 * @returns {string[]} the shortcuts that were changed
 */
function keepShortcutIcon({ source, dataFolder, program, folders, shell }) {
  const picture = fs.readFileSync(source);
  const icon = path.join(dataFolder, `icon-${crypto.createHash('sha256').update(picture).digest('hex').slice(0, 8)}.ico`);
  if (!fs.existsSync(icon) || fs.statSync(icon).size !== picture.length) fs.writeFileSync(icon, picture);
  const changed = [];
  for (const folder of folders) {
    let names = [];
    try { names = fs.readdirSync(folder).filter((n) => /\.lnk$/i.test(n)); } catch { /* no such folder here */ }
    for (const name of names) {
      const file = path.join(folder, name);
      try {
        const link = shell.readShortcutLink(file);
        if (link.target.toLowerCase() !== program.toLowerCase() || link.icon === icon) continue; // not ours, or already right
        if (shell.writeShortcutLink(file, 'update', { target: link.target, icon, iconIndex: 0 })) changed.push(file);
      } catch { /* a shortcut that can't be read or changed stays as it is */ }
    }
  }
  return changed;
}

/** Where Windows keeps the shortcuts a person sees: the taskbar, the Start menu and the desktop. */
const shortcutFolders = (appData, desktop) => [
  path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  desktop,
];

module.exports = { keepShortcutIcon, shortcutFolders };
