export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// appinstalled is only fired for installs the browser can report. Do not mark an
// accepted prompt as installed: the user can still cancel at the OS prompt.
const INSTALLED_KEY = 'pb_pwa_installed';
let installedThisPage = false;
let pendingPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function rememberInstallation() {
  installedThisPage = true;
  try { window.localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* storage can be blocked */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Allow the browser (e.g. Chrome Android) to show its native top install banner.
    pendingPrompt = event as InstallPromptEvent;
    // A new native install prompt is positive evidence the app can be installed
    // again, e.g. after uninstalling; clear any previous installation marker.
    installedThisPage = false;
    try { window.localStorage.removeItem(INSTALLED_KEY); } catch { /* storage can be blocked */ }
    notify();
  });
  window.addEventListener('appinstalled', () => {
    pendingPrompt = null;
    rememberInstallation();
    notify();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === INSTALLED_KEY) notify();
  });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', notify);
}

export function subscribeInstallPrompt(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getInstallPrompt() { return pendingPrompt; }

/** Called directly from a click handler to retain browser user activation. */
export async function requestAppInstall() {
  const prompt = pendingPrompt;
  if (!prompt) return false;
  pendingPrompt = null;
  notify();
  await prompt.prompt();
  return (await prompt.userChoice).outcome === 'accepted';
}

export function isInstalledApp() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true || installedThisPage) return true;
  try { return window.localStorage.getItem(INSTALLED_KEY) === '1'; } catch { return false; }
}

export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  const userAgent = navigator.userAgent;
  // iPadOS can advertise a desktop-style Macintosh user agent.
  return /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);
}

/** Manual fallback only; actual installation support is decided by the browser. */
export type InstallPlatform = 'ios' | 'android' | 'mac-safari' | 'desktop-firefox' | 'desktop';
export function getInstallPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  if (/Firefox|FxiOS/i.test(userAgent)) return 'desktop-firefox';
  if (/Macintosh/i.test(userAgent) && /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Brave/i.test(userAgent)) return 'mac-safari';
  return 'desktop';
}
