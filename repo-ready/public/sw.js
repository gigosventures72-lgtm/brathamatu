const CACHE_PREFIX = 'brathamatu-pwa-'
const SHELL_CACHE = `${CACHE_PREFIX}shell-v3`
const ASSET_CACHE = `${CACHE_PREFIX}assets-v3`
const SHELL_ASSETS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys()
      const currentCaches = new Set([SHELL_CACHE, ASSET_CACHE])
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && !currentCaches.has(name))
          .map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

function isVersionedStaticAsset(request, url) {
  return (
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/') &&
    request.method === 'GET' &&
    ['script', 'style', 'font', 'image'].includes(request.destination) &&
    url.pathname.includes('/assets/') &&
    /-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(url.pathname)
  )
}

function isSafeAssetResponse(response) {
  if (!response.ok || response.type === 'opaque') return false
  const contentType = response.headers.get('content-type') || ''
  return /^(text\/(javascript|css)|application\/(javascript|wasm)|font\/|image\/)/i.test(contentType)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () => {
        const offlinePage = await caches.match('/offline.html')
        return offlinePage || new Response('You are offline.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }),
    )
    return
  }

  if (!isVersionedStaticAsset(request, url)) return

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE)
      const cached = await cache.match(request)
      if (cached) return cached

      const response = await fetch(request)
      if (isSafeAssetResponse(response)) {
        await cache.put(request, response.clone())
      }
      return response
    })(),
  )
})
