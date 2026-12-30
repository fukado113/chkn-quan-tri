/* Service Worker — CHKN Offline-Ready PWA (v3.7.3) */
const SW_VERSION = '3.7.3';
const CACHE_NAME = 'chkn-pwa-v3.7.3';
const CDN_CACHE_NAME = 'chkn-cdn-v1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/core.css',
  './css/schedule-att.css',
  './css/hr-training-mobile.css',
  './css/mobile-fit.css',
  './js/01-core-state.js',
  './js/02-zip-openxml.js',
  './js/03-hr-teams.js',
  './js/04-schedule-engine.js',
  './js/05-attendance-engine.js',
  './js/06-export-excel.js',
  './js/07-sched-ui-modals.js',
  './js/08-training-db-ui.js',
  './js/09-ocr-import-export.js',
  './js/09b-smart-import.js',
  './js/09c-hr-export.js',
  './js/09d-cv-canvas.js',
  './js/10-batch-radar-backup.js',
  './js/11-drive-sync-inbox.js',
  './js/12-dashboard-pwa.js',
  './js/13-security-crypto.js',
  './js/14-personal-info-hub.js',
  './js/15-storage-vault.js',
  './js/16-equipment-vault.js',
  './js/17-annual-leave-ot.js',
  './js/18-universal-intake.js',
  './js/18b-auto-commit-undo.js',
  './js/19-safe-sandbox.js',
  './js/20-ocr-multi-subject.js',
  './js/21-sync-backup-guard.js',
  './js/22-training-valid-filter.js',
  './js/23-ocr-hardening.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(
        APP_SHELL.map(url =>
          fetch(new Request(url, { cache: 'reload' }))
            .then(resp => {
              if (!resp || !resp.ok) {
                throw new Error('APP_SHELL fetch failed: ' + url + ' (' + (resp ? resp.status : 'no-response') + ')');
              }
              return cache.put(url, resp);
            })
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
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME && k !== CDN_CACHE_NAME).map(k => caches.delete(k))))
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

  // Trang HTML chính: tôn trọng cache: 'reload'/'no-store', còn lại dùng Cache-First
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

  // Cache-First cho CSS/JS cục bộ (bỏ qua HTTP cache cũ khi miss), icon, manifest và thư viện CDN hợp lệ (không cache opaque)
  const isSameOrigin = url.origin === self.location.origin;
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached && req.cache !== 'no-store' && req.cache !== 'reload') return cached;
      const fetchReq = isSameOrigin ? new Request(req.url, { cache: 'reload' }) : req;
      return fetch(fetchReq).then(resp => {
        if (resp && resp.status === 200 && (resp.type === 'basic' || resp.type === 'cors')) {
          const clone = resp.clone();
          const targetCache = isSameOrigin ? CACHE_NAME : CDN_CACHE_NAME;
          caches.open(targetCache).then(c => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
