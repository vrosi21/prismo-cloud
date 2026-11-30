// The service worker: what makes Prismo an installable app that opens even
// with no connection. It keeps a copy of the app itself (the page and its
// scripts, styles and fonts) and nothing else. Your files, items and
// sign-in (/v1, /i, /s) always go straight to the server, never through
// this cache.
//
// - opening a page: the network first, so a new version shows at once;
//   offline, the last copy of the app
// - /assets/*: built files whose names change with their content, so a
//   copy never goes stale; kept after the first fetch

const CACHE = 'prismo-app-v1'
const KEEP = 120 // built files kept; older ones go first
const SERVER = /^\/(v1|i|s)\//

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add('/')).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || SERVER.test(url.pathname)) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            void caches.open(CACHE).then((c) => c.put('/', copy))
          }
          return res
        })
        .catch(() => caches.match('/').then((hit) => hit ?? Response.error())),
    )
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              void caches.open(CACHE).then(async (c) => {
                await c.put(req, copy)
                const keys = (await c.keys()).filter((k) => new URL(k.url).pathname.startsWith('/assets/'))
                for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await c.delete(old)
              })
            }
            return res
          }),
      ),
    )
  }
})

// --- Notifications (the server's reminders and morning brief) ---------------
// The message is JSON: {title, body, tag, url, item, actions}. "done" ticks
// the task off and "snooze" asks for it again in 10 minutes, both without
// opening the app; a tap on the notification opens the item.

self.addEventListener('push', (event) => {
  let m = {}
  try {
    m = event.data ? event.data.json() : {}
  } catch {
    m = { title: 'Prismo', body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(m.title || 'Prismo', {
      body: m.body || '',
      tag: m.tag || undefined,
      renotify: Boolean(m.tag),
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: m,
      actions: (m.actions || []).slice(0, 2),
    }),
  )
})

const call = (path, method, body) =>
  fetch(path, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

self.addEventListener('notificationclick', (event) => {
  const m = event.notification.data || {}
  event.notification.close()
  if (event.action === 'done' && m.item) {
    event.waitUntil(call(`/v1/items/${m.item}`, 'PATCH', { status: 'done' }))
    return
  }
  if (event.action === 'snooze') {
    event.waitUntil(call('/v1/push/snooze', 'POST', { item: m.item || '', minutes: 10, title: m.title, body: m.body }))
    return
  }
  const url = new URL(m.url || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      // The app already open: to the front, at the item. A window the worker
      // does not control cannot be sent anywhere; then a new one opens.
      for (const c of open) {
        if ('focus' in c) return c.focus().then(() => c.navigate(url)).catch(() => self.clients.openWindow(url))
      }
      return self.clients.openWindow(url)
    }),
  )
})
