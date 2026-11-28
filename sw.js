/**
 * ============================================================================
 * Service Worker (sw.js)
 * منظومة بطاقة الأداء المتوازن – مكتب الخدمة الاجتماعية والصحة المدرسية والإرشاد النفسي
 * مراقبة التربية والتعليم سلوق
 * ============================================================================
 * الوظيفة:
 * 1. تخزين ملفات الواجهة الأساسية (index.html, manifest.json) للعمل بلا إنترنت بعد أول فتح.
 * 2. تخزين خط Cairo من Google Fonts ومكتبات Firebase GStatic CDN في الذاكرة المخبأة (Cache).
 * 3. تمرير طلبات الاتصال المباشر بقاعدة بيانات Firestore وخدمات المصادقة دون اعتراضها،
 *    ليتولى نظام persistentLocalCache في Firestore مزامنة البيانات تلقائياً عند عودة الشبكة.
 */

const CACHE_NAME = 'bsc-saluq-cache-v1';

// الملفات الأساسية وحزم CDN المطلوب تخزينها للعمل بدون إنترنت
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'
];

// حدث التثبيت: تخزين الملفات الأساسية ومكتبات Firebase والخطوط
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of PRECACHE_ASSETS) {
        try {
          const response = await fetch(asset, { mode: 'cors', credentials: 'omit' });
          if (response && (response.ok || response.type === 'opaque')) {
            await cache.put(asset, response);
          }
        } catch (err) {
          // في حال تعذر جلب أحد الموارد الخارجية أثناء التثبيت، يُخزن عند أول طلب لاحق
          console.warn('[SW] تخطي التخزين المسبق للمورد:', asset, err);
        }
      }
    })
  );
});

// حدث التفعيل: تنظيف أي نسخ كاش قديمة والسيطرة الفورية على الصفحات المفتوحة
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      )
    ).then(() => self.clients.claim())
  );
});

// حدث جلب الموارد (Fetch): استراتيجية ذكية للعمل بلا إنترنت
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // نتعامل فقط مع طلبات GET
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // عدم اعتراض اتصالات Firestore الحية أو Firebase Auth API (تدار عبر persistentLocalCache في Firestore)
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com')
  ) {
    return;
  }

  // استراتيجية Stale-While-Revalidate للملفات الثابتة، الخطوط، ومكتبات Firebase JS SDK
  const isStaticAsset =
    url.origin === self.location.origin ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('www.gstatic.com');

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const networkFetch = fetch(request)
          .then((networkResponse) => {
            if (
              networkResponse &&
              (networkResponse.status === 200 || networkResponse.type === 'opaque')
            ) {
              const responseClone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => {
                cache.put(request, responseClone);
              });
            }
            return networkResponse;
          })
          .catch(() => {
            // إذا انقطع الإنترنت وكنا نطلب صفحة HTML، نعيد index.html من الكاش
            if (request.mode === 'navigate') {
              return caches.match('./index.html') || caches.match('./');
            }
            return cachedResponse;
          });

        // إرجاع النسخة المخبأة فوراً إن وجدت، مع تحديثها في الخلفية
        return cachedResponse || networkFetch;
      })
    );
  }
});
