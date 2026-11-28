/* أصول عامة فقط. بيانات الحساب والتقارير يديرها Firebase وIndexedDB في الصفحة. */
const VERSION = 'saluq-bsc-periods-v3';
const PREFIX = 'saluq-bsc:' + self.registration.scope + ':';
const CORE = PREFIX + VERSION;
const ASSETS = CORE + ':assets';
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const CAIRO = 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap';
const FILES = [
  './index.html', './manifest.json', './assets/icon-192.png',
  './assets/icon-512.png', './assets/maskable-512.png'
];
const MODULES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'];
const absolute = path => new URL(path, self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE);
    await cache.addAll(FILES.map(file => new Request(absolute(file), {cache: 'reload'})));
    // قد يتعذر CDN مؤقتاً. يبقى هيكل التطبيق متاحاً ويعيد المحاولة عند عودة الاتصال.
    await warmAssets();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CORE && key !== ASSETS) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

let warming;
function warmAssets() {
  if (warming) return warming;
  warming = (async () => {
    const cache = await caches.open(ASSETS);
    const get = async url => {
      const saved = await cache.match(url);
      if (saved) return saved;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6500);
      try {
        const response = await fetch(url, {mode: 'cors', signal: controller.signal});
        if (!response.ok) throw new Error('asset');
        await cache.put(url, response.clone());
        return response;
      } finally {
        clearTimeout(timeout);
      }
    };
    const fonts = async () => {
      const response = await get(CAIRO);
      const css = await response.text();
      const urls = Array.from(new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^\s)'"]+/g) || []));
      if (!urls.length) return false;
      const files = await Promise.allSettled(urls.map(get));
      return files.every(file => file.status === 'fulfilled');
    };
    const loaded = await Promise.allSettled([
      ...MODULES.map(file => get(SDK + file)), fonts()
    ]);
    return {
      sdk: loaded.slice(0, 3).every(result => result.status === 'fulfilled'),
      font: loaded[3].status === 'fulfilled' && loaded[3].value === true
    };
  })().finally(() => { warming = undefined; });
  return warming;
}

self.addEventListener('message', event => {
  if (event.data === 'WARM_ASSETS') {
    event.waitUntil(warmAssets().then(result => event.source?.postMessage({type: 'ASSETS', ...result})));
  }
  if (event.data === 'APPLY_UPDATE') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && (url.href.split(/[?#]/)[0] === absolute('./') ||
      url.href.split(/[?#]/)[0] === absolute('./index.html'))) {
    event.respondWith((async () => {
      const cache = await caches.open(CORE);
      // شبكة أولاً، لحفظ آخر إعدادات الموقع التي نُشرت على GitHub.
      try {
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(absolute('./index.html'), response.clone());
          return response;
        }
      } catch { /* داخل النطاق، نستخدم الصفحة المحفوظة */ }
      return (await cache.match(absolute('./index.html'))) || Response.error();
    })());
    return;
  }
  const local = FILES.some(file => absolute(file) === url.href);
  const publicAsset = url.href === CAIRO ||
    (url.origin === 'https://www.gstatic.com' && MODULES.some(file => SDK + file === url.href)) ||
    (url.origin === 'https://fonts.gstatic.com' && url.pathname.startsWith('/s/cairo'));
  if (!local && !publicAsset) return;
  event.respondWith((async () => {
    const cache = await caches.open(local ? CORE : ASSETS);
    const saved = await cache.match(url.href);
    if (saved) return saved;
    const response = await fetch(request);
    if (response.ok && response.type !== 'opaque') await cache.put(url.href, response.clone());
    return response;
  })());
});
