const CACHE_NAME = 'scannerrin-v5.0.0';
const CORE_ASSETS = [
    './',
    './index.html',
    './css/liquidglass.css',
    './vendor/jspdf.umd.min.js',
    './vendor/pdf.min.js',
    './vendor/pdf.worker.min.js',
    './vendor/heic2any.min.js',
    './js/vision-ai.js',
    './js/ocr-translate.js',
    './js/pdf-toolbox.js',
    './js/vault-sync.js',
    './js/editor-suite.js',
    './js/mobile-native.js',
    './js/auto-updater.js',
    './js/app.js',
    './icons/logo-scannerrin.svg',
    './icons/logo-scanrinpro.svg',
    './icons/apple-touch-icon.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-192.png',
    './icons/icon-maskable-512.png',
    './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('message', (event) => {
    const type = event.data && event.data.type;
    if (type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (type === 'PURGE_OLD_CACHES') {
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).catch(() => {});
    }
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = event.request.url || '';
    if (
        url.includes('/api/') ||
        url.includes('api.github.com') ||
        url.includes('server-info.json') ||
        url.includes('version.json') ||
        url.includes('/downloads/') ||
        url.endsWith('.apk') ||
        url.endsWith('.mobileconfig')
    ) {
        return;
    }

    // Cache-first for immutable vendor libraries & PNG icons (instant startup & offline-proof)
    if (url.includes('/vendor/') || url.includes('/icons/')) {
        event.respondWith(
            caches.match(event.request).then((cached) => {
                if (cached) return cached;
                return fetch(event.request).then((res) => {
                    if (res && res.ok) {
                        const clone = res.clone();
                        caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
                    }
                    return res;
                });
            })
        );
        return;
    }

    // Network-first with full offline cache fallback (including query-param navigation like ?source=ios_app)
    event.respondWith(
        fetch(event.request)
            .then((res) => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
                }
                return res;
            })
            .catch(() =>
                caches.match(event.request, { ignoreSearch: event.request.mode === 'navigate' })
                    .then((hit) => hit || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined))
            )
    );
});
