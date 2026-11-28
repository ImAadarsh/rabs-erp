import { create } from 'zustand';

const COLLAPSE_KEY = 'rabs.sidebar';

type UIState = {
  /** Mobile drawer visibility. */
  sidebarOpen: boolean;
  toggleSidebar: (open?: boolean) => void;
  /** Desktop sidebar collapsed to the icon rail (persisted, mirrored on <html data-sidebar>). */
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
};

export const useUI = create<UIState>((set) => ({
  sidebarOpen: false,
  toggleSidebar: (open) => set((s) => ({ sidebarOpen: typeof open === 'boolean' ? open : !s.sidebarOpen })),
  sidebarCollapsed: false,
  setSidebarCollapsed: (collapsed) => {
    if (typeof document !== 'undefined') {
      if (collapsed) document.documentElement.dataset.sidebar = 'collapsed';
      else delete document.documentElement.dataset.sidebar;
      try {
        localStorage.setItem(COLLAPSE_KEY, collapsed ? 'collapsed' : 'expanded');
      } catch {}
    }
    set({ sidebarCollapsed: collapsed });
  },
  commandOpen: false,
  setCommandOpen: (open) => set({ commandOpen: open }),
  shortcutsOpen: false,
  setShortcutsOpen: (open) => set({ shortcutsOpen: open })
}));

const NAV_START_EVENT = 'rabs:nav-start';

/** Starts the top progress bar for programmatic navigations (router.push). */
export function startNavProgress() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(NAV_START_EVENT));
}

export function onNavStart(listener: () => void): () => void {
  window.addEventListener(NAV_START_EVENT, listener);
  return () => window.removeEventListener(NAV_START_EVENT, listener);
}

/** Inline script for <head>: applies the saved rail state before paint to avoid a layout jump. */
export const SIDEBAR_BOOT_SCRIPT = `try{if(localStorage.getItem('${COLLAPSE_KEY}')==='collapsed')document.documentElement.dataset.sidebar='collapsed'}catch(e){}`;

export function readSidebarCollapsed(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.sidebar === 'collapsed';
}
