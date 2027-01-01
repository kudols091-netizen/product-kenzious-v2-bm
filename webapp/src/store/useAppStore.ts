import { create } from 'zustand';
import type { ExtensionSessionState, LangCode, RouteKey, ThemeMode } from '../types';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

interface AppStoreState {
  theme: ThemeMode;
  lang: LangCode;
  sidebarCollapsed: boolean;
  privacyBlur: boolean;
  route: RouteKey;
  extension: ExtensionSessionState;
  toasts: ToastMessage[];
  authMode: 'local' | 'vps';
  authenticated: boolean;
  ownerName: string;
  username: string;
  userRole: 'owner' | 'customer';
  expiresAt: string | null;
  mailMode: 'cloud' | 'mail_tm';
  mailDomain: string;
  mailPrefix: string;
  csrfToken: string;

  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
  setLang: (l: LangCode) => void;
  toggleSidebar: () => void;
  togglePrivacyBlur: () => void;
  setRoute: (r: RouteKey) => void;
  setExtensionState: (patch: Partial<ExtensionSessionState>) => void;
  pushToast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;
  setAuth: (
    patch: Partial<
      Pick<
        AppStoreState,
        'authMode' | 'authenticated' | 'ownerName' | 'username' | 'userRole' | 'expiresAt' | 'mailMode' | 'mailDomain' | 'mailPrefix' | 'csrfToken'
      >
    >
  ) => void;
}

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('kz_v2_theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function applyThemeToDocument(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  document.body.classList.toggle('theme-light', theme === 'light');
  try {
    localStorage.setItem('kz_v2_theme', theme);
  } catch {
    // ignore
  }
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const initTheme = getInitialTheme();
  applyThemeToDocument(initTheme);

  return {
    theme: initTheme,
    lang: 'vi',
    sidebarCollapsed: false,
    privacyBlur: false,
    route: 'home',
    extension: {
      extensionInstalled: false,
      extensionVersion: '',
      fbConnected: false,
      fbUid: '',
      fbName: '',
      fbHasToken: false,
      igConnected: false,
      igUid: '',
    },
    toasts: [],
    authMode: 'local',
    authenticated: true, // Personal mode: local instant access unless VPS auth explicitly required
    ownerName: 'Kenzious Owner',
    username: '',
    userRole: 'customer',
    expiresAt: null,
    mailMode: 'cloud',
    mailDomain: 'kenzious.com',
    mailPrefix: 'kzbm',
    csrfToken: '',

    setTheme: (theme) => {
      applyThemeToDocument(theme);
      set({ theme });
    },
    toggleTheme: () => {
      const next = get().theme === 'dark' ? 'light' : 'dark';
      applyThemeToDocument(next);
      set({ theme: next });
    },
    setLang: (lang) => set({ lang }),
    toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    togglePrivacyBlur: () => set((s) => ({ privacyBlur: !s.privacyBlur })),
    setRoute: (route) => set({ route }),
    setExtensionState: (patch) =>
      set((s) => ({ extension: { ...s.extension, ...patch } })),
    pushToast: (text, kind = 'info') => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4200);
    },
    dismissToast: (id) =>
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    setAuth: (patch) => set((s) => ({ ...s, ...patch })),
  };
});
