import { useEffect } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const visible = (el: HTMLElement) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
const openDialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')];

/**
 * Keyboard handling for every window that opens over the page (all of them use role="dialog" and aria-modal):
 * focus moves into the window when it opens, Tab and Shift+Tab stay inside the topmost one, and focus goes back to
 * the button that opened it when it closes. Done in one place so a new dialog gets it without any extra code.
 */
export function useDialogFocus(): void {
  useEffect(() => {
    const openers = new Map<HTMLElement, HTMLElement | null>();

    const arrive = (d: HTMLElement) => {
      if (openers.has(d)) return;
      const active = document.activeElement as HTMLElement | null;
      openers.set(d, active && active !== document.body ? active : null);
      if (d.contains(document.activeElement) && document.activeElement !== d) return; // the dialog already placed focus itself (e.g. the command palette)
      // a text box or menu to type in gets the focus; otherwise the window itself, so Space and Enter do not press a button by accident.
      // The flight screen is worked with the keyboard, so there a box to type in would swallow its keys
      const field = d.hasAttribute('data-keys') ? null : d.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="range"]):not([type="checkbox"]), textarea, select');
      if (field && visible(field)) field.focus();
      else { d.setAttribute('tabindex', '-1'); d.focus({ preventScroll: true }); }
    };

    const leave = (d: HTMLElement) => {
      const back = openers.get(d);
      openers.delete(d);
      if (back && document.contains(back) && !openDialogs().length) back.focus({ preventScroll: true });
    };

    const scan = () => {
      const now = openDialogs();
      now.forEach(arrive);
      [...openers.keys()].forEach((d) => { if (!now.includes(d)) leave(d); });
    };

    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    scan();

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const dialogs = openDialogs();
      const top = dialogs[dialogs.length - 1];
      if (!top) return;
      const items = [...top.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
      if (!items.length) { e.preventDefault(); top.focus(); return; }
      const first = items[0]!, last = items[items.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !top.contains(active) || active === top) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { mo.disconnect(); document.removeEventListener('keydown', onKey); };
  }, []);
}
