/*
 * BrathaMatu POS — legacy service worker retirement.
 *
 * A previous standalone POS app was served from /pos/ with its own service
 * worker ("restaurant-pos-pwa-*") that cached an older terminal design. The
 * unified BrathaMatu POS terminal now lives inside the main SPA, so this
 * worker exists only to evict the legacy caches and hand control back to the
 * network. It intentionally has no fetch handler: once active (or once it
 * unregisters itself), every /pos/* request goes straight to the server,
 * which serves the current SPA shell.
 */
const LEGACY_CACHE_PREFIX = 'restaurant-pos-pwa-'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys()
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(LEGACY_CACHE_PREFIX))
          .map((name) => caches.delete(name)),
      )
      await self.clients.claim()
      await self.registration.unregister()
    })(),
  )
})
