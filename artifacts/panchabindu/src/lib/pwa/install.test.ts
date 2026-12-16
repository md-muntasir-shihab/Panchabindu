import assert from 'node:assert/strict';
import test from 'node:test';

test('install event is captured, used once, and confirmed installations suppress prompts', async () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
    removeItem: (key: string) => { stored.delete(key); },
  };
  const win = new EventTarget() as EventTarget & { localStorage: typeof storage; matchMedia: () => { matches: boolean; addEventListener: () => void } };
  win.localStorage = storage;
  let standalone = false;
  win.matchMedia = () => ({ matches: standalone, addEventListener: () => {} });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Android', maxTouchPoints: 1 } });
  try {
    const pwa = await import('./install');
    let updates = 0;
    const unsubscribe = pwa.subscribeInstallPrompt(() => { updates++; });
    let prompted = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' }> };
    event.prompt = async () => { prompted++; };
    event.userChoice = Promise.resolve({ outcome: 'accepted' });
    win.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(pwa.getInstallPrompt(), event);
    assert.equal(await pwa.requestAppInstall(), true);
    assert.equal(prompted, 1);
    assert.equal(await pwa.requestAppInstall(), false);
    assert.equal(pwa.isInstalledApp(), false, 'acceptance alone is not installation');
    win.dispatchEvent(new Event('appinstalled'));
    assert.equal(pwa.isInstalledApp(), true);
    assert.equal(storage.getItem('pb_pwa_installed'), '1');
    assert.ok(updates >= 3);
    unsubscribe();
    // A new browser install event can be issued after the app is uninstalled.
    const newPrompt = new Event('beforeinstallprompt', { cancelable: true });
    win.dispatchEvent(newPrompt);
    assert.equal(pwa.isInstalledApp(), false);
    assert.equal(storage.getItem('pb_pwa_installed'), null);
    standalone = true;
    assert.equal(pwa.isInstalledApp(), true);
    assert.equal(pwa.isMobileDevice(), true);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'navigator');
  }
});

test('manual install guidance selects appropriate device and browser', async () => {
  const { getInstallPlatform } = await import('./install');
  assert.equal(getInstallPlatform('Mozilla iPhone Safari'), 'ios');
  assert.equal(getInstallPlatform('Mozilla Macintosh Safari', 5), 'ios');
  assert.equal(getInstallPlatform('Mozilla Android Firefox'), 'android');
  assert.equal(getInstallPlatform('Mozilla Macintosh Version/17.0 Safari/605.1'), 'mac-safari');
  assert.equal(getInstallPlatform('Mozilla Macintosh Chrome/120 Safari/537.36'), 'desktop');
  assert.equal(getInstallPlatform('Mozilla Windows Firefox/120'), 'desktop-firefox');
  assert.equal(getInstallPlatform('Mozilla Windows Edg/120'), 'desktop');
});
