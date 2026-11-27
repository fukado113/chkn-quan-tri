/* Service Worker — CHKN Offline-Ready PWA (v1.3.1) */
const SW_VERSION = '1.3.1';
const CACHE_NAME = 'chkn-pwa-v1.3.1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(
        APP_SHELL.map(url =>
          fetch(new Request(url, { cache: 'reload' }))
            .then(resp => {
              if (resp && resp.ok) return cache.put(url, resp);
            })
            .catch(() => {})
        )
      )
    )
  );
  // Không tự gọi skipWaiting() ở đây để giữ bản mới ở trạng thái chờ (waiting),
  // giúp App trên điện thoại hiển thị nút "Cập nhật ngay" cho người dùng chủ động bấm.
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: SW_VERSION, cacheName: CACHE_NAME });
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Luôn đi thẳng mạng (không cache) cho API Google Apps Script, version.json và sw.js
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('googleusercontent.com') ||
    url.pathname.endsWith('/version.json') ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  // Trang HTML chính: tôn trọng cache: 'reload'/'no-store' khi kiểm tra hoặc tải lại,
  // còn lại dùng Cache-First (mở tức thì, ổn định offline & hiện nút Cập nhật rõ ràng khi có bản mới)
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    if (req.cache === 'reload' || req.cache === 'no-store') {
      event.respondWith(
        fetch(new Request(req.url, { cache: 'reload' }))
          .then(resp => {
            if (resp && resp.ok) {
              const clone = resp.clone();
              caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
            }
            return resp;
          })
          .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
      );
      return;
    }

    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return caches.match('./index.html').then(fallbackCached => {
          if (fallbackCached && (req.mode === 'navigate' || url.pathname.endsWith('/'))) {
            return fallbackCached;
          }
          return fetch(new Request(req.url, { cache: 'reload' }))
            .then(resp => {
              if (resp && resp.ok) {
                const clone = resp.clone();
                caches.open(CACHE_NAME).then(c => {
                  c.put(req, clone.clone()).catch(() => {});
                  if (req.mode === 'navigate' || url.pathname.endsWith('/')) {
                    c.put('./index.html', clone).catch(() => {});
                  }
                }).catch(() => {});
              }
              return resp;
            })
            .catch(() => fallbackCached || caches.match('./index.html'));
        });
      })
    );
    return;
  }

  // Cache-First cho icon, manifest, font và thư viện CDN (XLSX, JSZip, pdf.js)
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(resp => {
        if (resp && (resp.status === 200 || resp.type === 'opaque')) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
