// Offline shell: hashed build assets and illustrations are cached, pages fall back to the cached app shell.
// API calls always go to the network.
// Three caches, so each can be kept in bounds: the shell, build assets (new hashes with every deploy) and
// illustrations (?v=<mtime>, a new version replaces the old one). Bump a name to start that cache afresh.
const SHELL = 'tasted-shell-v1'
const ASSETS = 'tasted-assets-v1'
const IMAGES = 'tasted-images-v1'
const KEEP = [SHELL, ASSETS, IMAGES]
const LIMITS = { [ASSETS]: 60, [IMAGES]: 1500 }
const SHELL_FILES = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png']

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()))
})

// Drops every cache that isn't one of the current three.
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Stores a response; for an illustration, other versions of the same picture go. Past the limit the oldest
// entries go (cache.keys() lists them in the order they were added).
async function store(name, request, response) {
  const cache = await caches.open(name)
  const keys = await cache.keys()
  const path = new URL(request.url).pathname
  if (name === IMAGES) {
    await Promise.all(keys.filter(k => new URL(k.url).pathname === path && k.url !== request.url).map(k => cache.delete(k)))
  }
  await cache.put(request, response)
  const all = await cache.keys()
  const extra = all.length - LIMITS[name]
  if (extra > 0) await Promise.all(all.slice(0, extra).map(k => cache.delete(k)))
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return

  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok && res.headers.get('content-type')?.includes('text/html')) {
            const copy = res.clone()
            caches.open(SHELL).then(c => c.put('/', copy))
          }
          return res
        })
        .catch(() => caches.match('/')),
    )
    return
  }

  const name = url.pathname.startsWith('/assets/') ? ASSETS
    : url.pathname.startsWith('/images/') || url.pathname.startsWith('/images-white/') ? IMAGES : null
  if (name) {
    e.respondWith(
      caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
        if (res.ok) e.waitUntil(store(name, e.request, res.clone()))
        return res
      })),
    )
  }
})
