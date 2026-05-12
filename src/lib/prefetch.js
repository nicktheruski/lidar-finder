/**
 * Tile-prefetch utilities.
 *
 * Calculates all tile URLs needed to display each tour waypoint then asks the
 * service worker to fetch and cache them.  Once cached, tiles are served
 * instantly even on a slow venue WiFi.
 */

// ---------------------------------------------------------------------------
// Tile coordinate maths
// ---------------------------------------------------------------------------

/** WGS-84 lat/lng → slippy-map tile coords at zoom z */
function latLngToTile(lat, lng, z) {
  const n    = 1 << z
  const x    = Math.floor((lng + 180) / 360 * n)
  const sinL = Math.sin(lat * Math.PI / 180)
  const y    = Math.floor(
    (0.5 - Math.log((1 + sinL) / (1 - sinL)) / (4 * Math.PI)) * n,
  )
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
    z,
  }
}

/** Tile (x, y, z) → Web Mercator BBOX string for WMS requests */
function tileToBBoxEpsg3857(x, y, z) {
  const ORIGIN = 20037508.342789244
  const size   = (2 * ORIGIN) / (1 << z)
  const minX   =  x      * size - ORIGIN
  const maxX   = (x + 1) * size - ORIGIN
  const minY   = ORIGIN  - (y + 1) * size
  const maxY   = ORIGIN  -  y      * size
  return `${minX},${minY},${maxX},${maxY}`
}

// ---------------------------------------------------------------------------
// URL builders (must match the URLs MapLibre actually requests)
// ---------------------------------------------------------------------------

const EA_ENDPOINT = 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wms'
const EA_LAYER    = 'Lidar_Composite_Hillshade_DTM_1m'

function eaWmsUrl(x, y, z) {
  const bbox = tileToBBoxEpsg3857(x, y, z)
  // Match the exact query string MapLibre sends (from buildWmsTileUrl)
  return (
    `${EA_ENDPOINT}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap` +
    `&LAYERS=${EA_LAYER}&STYLES=&FORMAT=image%2Fpng&TRANSPARENT=true` +
    `&CRS=EPSG%3A3857&WIDTH=256&HEIGHT=256&BBOX=${bbox}`
  )
}

function satUrl(x, y, z)      { return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` }
function cartoUrl(x, y, z)    { return `https://basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png` }
function terrariumUrl(x, y, z){ return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png` }

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build all tile URLs needed to display a location at the given zoom ± 2 zoom
 * levels, within a square of `radius` tiles around the centre tile.
 */
export function getTileUrlsForWaypoint(lat, lng, zoom, radius = 3) {
  const urls  = []
  const zooms = [
    Math.max(8,  zoom - 2),
    Math.max(8,  zoom - 1),
    zoom,
    Math.min(18, zoom + 1),
  ]

  for (const z of zooms) {
    const c = latLngToTile(lat, lng, z)
    const n = 1 << z

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = c.x + dx
        const y = c.y + dy
        if (x < 0 || y < 0 || x >= n || y >= n) continue

        urls.push(satUrl(x, y, z))
        urls.push(cartoUrl(x, y, z))
        urls.push(terrariumUrl(x, y, z))
        urls.push(eaWmsUrl(x, y, z))
      }
    }
  }

  // Deduplicate (same tile can appear at shared zoom boundaries)
  return [...new Set(urls)]
}

/**
 * Ask the active service worker to prefetch all tiles for the given waypoints.
 *
 * `onProgress(done, total)` is called after each tile attempt.
 * Returns a Promise that resolves when all tiles are processed.
 */
export function prefetchWaypoints(waypoints, onProgress) {
  if (!navigator.serviceWorker?.controller) {
    return Promise.reject(
      new Error('Service worker not active — reload the page then try again.'),
    )
  }

  const allUrls = waypoints.flatMap(wp =>
    getTileUrlsForWaypoint(wp.center[1], wp.center[0], Math.round(wp.zoom)),
  )
  const urls = [...new Set(allUrls)]

  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker.controller

    const handler = ({ data }) => {
      if (!data) return
      if (data.type === 'PREFETCH_PROGRESS') onProgress?.(data.done, data.total)
      if (data.type === 'PREFETCH_DONE') {
        navigator.serviceWorker.removeEventListener('message', handler)
        resolve()
      }
    }

    navigator.serviceWorker.addEventListener('message', handler)
    sw.postMessage({ type: 'PREFETCH_TILES', urls })
  })
}
