import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Link = { target: string; icon?: string; iconIndex?: number; appUserModelId?: string };
const { keepShortcutIcon } = createRequire(import.meta.url)('../desktop/shortcutIcon.cjs') as {
  keepShortcutIcon: (o: { source: string; dataFolder: string; program: string; folders: string[]; shell: unknown }) => string[];
};

/** Shortcuts are plain text here; in the app, Windows reads and writes them through Electron. */
const shell = {
  readShortcutLink: (file: string): Link => JSON.parse(readFileSync(file, 'utf8')),
  writeShortcutLink: (file: string, _how: string, change: Link) => { writeFileSync(file, JSON.stringify({ ...shell.readShortcutLink(file), ...change })); return true; },
};

describe('the icon on the Windows taskbar', () => {
  let dir = '';
  const at = (n: string) => path.join(dir, n);
  const run = () => keepShortcutIcon({ source: at('logo.ico'), dataFolder: dir, program: 'C:\\Trajectory\\Trajectory.exe', folders: [dir, at('missing')], shell });
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'icon-'));
    writeFileSync(at('logo.ico'), 'first logo');
    writeFileSync(at('ours.lnk'), JSON.stringify({ target: 'C:\\trajectory\\Trajectory.exe', icon: 'C:\\Trajectory\\Trajectory.exe', appUserModelId: 'app.id' }));
    writeFileSync(at('other.lnk'), JSON.stringify({ target: 'C:\\Other.exe', icon: 'C:\\Other.exe' }));
    writeFileSync(at('broken.lnk'), 'not a shortcut');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('points only its own shortcuts at a copy outside the program folder, once', () => {
    expect(run()).toEqual([at('ours.lnk')]);
    const link = shell.readShortcutLink(at('ours.lnk'));
    expect(path.dirname(link.icon!)).toBe(dir);
    expect(readFileSync(link.icon!, 'utf8')).toBe('first logo');
    expect(link.appUserModelId).toBe('app.id');
    expect(shell.readShortcutLink(at('other.lnk')).icon).toBe('C:\\Other.exe');
    expect(readFileSync(at('broken.lnk'), 'utf8')).toBe('not a shortcut');
    expect(run()).toEqual([]);
  });

  it('gives a new logo a new file name, so Windows cannot keep showing the old one', () => {
    run();
    const old = shell.readShortcutLink(at('ours.lnk')).icon;
    writeFileSync(at('logo.ico'), 'second logo');
    expect(run()).toEqual([at('ours.lnk')]);
    expect(shell.readShortcutLink(at('ours.lnk')).icon).not.toBe(old);
    expect(readdirSync(dir).filter((n) => n.startsWith('icon-'))).toHaveLength(2);
  });

  it('is packed into the app', () => {
    const files = JSON.parse(readFileSync(path.join(__dirname, '../desktop/package.json'), 'utf8')).build.files;
    expect(files).toContain('shortcutIcon.cjs');
  });
});
