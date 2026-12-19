const CACHE_NAME = 'scanrinpro-v3.0.0';
const CORE_ASSETS = [
    './',
    './index.html',
    './css/liquidglass.css',
    './js/vision-ai.js',
    './js/ocr-translate.js',
    './js/pdf-toolbox.js',
    './js/vault-sync.js',
    './js/app.js',
    './icons/logo-scanrinpro.svg',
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

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    if (event.request.url.includes('/api/') || event.request.url.includes('server-info.json')) return;
    event.respondWith(
        fetch(event.request)
            .then((res) => {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
                return res;
            })
            .catch(() => caches.match(event.request))
    );
});
