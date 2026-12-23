/**
 * M10-P2b (issue #100): whether the shared shell's sidebar is collapsed on desktop.
 *
 * A device setting, like the theme: kept in `localStorage` (`mediease-sidebar`), default open.
 * It only applies from the `lg` breakpoint up, where the sidebar is a fixed left column; below it
 * the shell uses the off-canvas drawer, which this never touches. Collapsing adds
 * `sidebar-collapsed` to `<html>`, which `globals.css` uses to hide the column (width 0) at `lg`.
 */

export const SIDEBAR_KEY = "mediease-sidebar";
const COLLAPSED_CLASS = "sidebar-collapsed";

export function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "collapsed";
  } catch {
    return false;
  }
}

export function applyCollapsed(collapsed: boolean): void {
  document.documentElement.classList.toggle(COLLAPSED_CLASS, collapsed);
}

const listeners = new Set<() => void>();

export function setCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "collapsed" : "open");
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  applyCollapsed(collapsed);
  for (const listener of listeners) listener();
}

export function subscribeCollapsed(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SIDEBAR_KEY) {
      applyCollapsed(readCollapsed());
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Runs before the shell paints, so a collapsed sidebar does not flash open first. Mirrors
 * `readCollapsed`; keep them in step. Rendered with the response's CSP nonce by `SidebarScript`.
 */
export const SIDEBAR_SCRIPT = `(function(){try{if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed")document.documentElement.classList.add("${COLLAPSED_CLASS}")}catch(e){}})();`;
