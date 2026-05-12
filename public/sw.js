/**
 * Service worker for the LiDAR Viewer.
 *
 * Strategy: cache-first for all map tiles (satellite, cartoDB, Terrarium,
 * Environment Agency WMS, National Library of Scotland).  Tiles are
 * immutable for a given URL so we never need to revalidate.
 *
 * The main thread can send { type: 'PREFETCH_TILES', urls: [...] } to warm
 * the cache before a presentation.  Progress is reported back via postMessage.
 */

const CACHE = 'lidar-tiles-v1'
const BATCH = 8 // concurrent prefetch requests

// Hostnames whose responses we want to cache
const TILE_HOSTS = new Set([
  'server.arcgisonline.com',
  'basemaps.cartocdn.com',
  's3.amazonaws.com',
  'mapseries-tilesets.s3.amazonaws.com',
  'environment.data.gov.uk',
])

function isTileRequest(url) {
  try {
    return TILE_HOSTS.has(new URL(url).hostname)
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

// ---------------------------------------------------------------------------
// Fetch interception — cache-first
// ---------------------------------------------------------------------------

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  if (!isTileRequest(event.request.url)) return
  event.respondWith(cacheFirst(event.request))
})

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit

  try {
    const response = await fetch(request)
    if (response.ok) cache.put(request, response.clone())
    return response
  } catch (err) {
    // Offline: try stale cache as last resort
    const stale = await cache.match(request)
    if (stale) return stale
    throw err
  }
}

// ---------------------------------------------------------------------------
// Prefetch message handler
// ---------------------------------------------------------------------------

self.addEventListener('message', async (event) => {
  if (event.data?.type !== 'PREFETCH_TILES') return

  const { urls } = event.data
  const client = event.source
  const cache = await caches.open(CACHE)

  let done = 0
  const total = urls.length

  function report() {
    client?.postMessage({ type: 'PREFETCH_PROGRESS', done, total })
  }

  for (let i = 0; i < urls.length; i += BATCH) {
    const batch = urls.slice(i, i + BATCH)
    await Promise.allSettled(
      batch.map(async (url) => {
        try {
          // Skip if already cached
          if (!(await cache.match(url))) {
            const res = await fetch(url)
            if (res.ok) await cache.put(url, res)
          }
        } catch {
          // Ignore individual tile errors (e.g. no coverage)
        } finally {
          done++
          report()
        }
      })
    )
  }

  client?.postMessage({ type: 'PREFETCH_DONE', total })
})
