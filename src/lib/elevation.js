// ─────────────────────────────────────────────────────────────────────────────
// Elevation sampling — primary source: Environment Agency 1m LiDAR via WMS
// GetFeatureInfo (true 1m vertical resolution).  Falls back to Terrarium
// (global ~30m SRTM-derived) for points outside UK coverage or after EA
// retries are exhausted.  Each returned sample reports its source so callers
// can flag profiles that used coarse fallback data.
// ─────────────────────────────────────────────────────────────────────────────

const TERRARIUM_URL  = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const TERRARIUM_ZOOM = 14

const EA_TIMEOUT_MS = 8000
const EA_RETRIES    = 2     // up to 3 attempts total per sample

// ── Mercator projection (matches YearTimeline.jsx) ──────────────────────────
function toMercator(lat, lng) {
  const x = lng * 20037508.34 / 180
  const y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (Math.PI / 180) * 20037508.34 / 180
  return { x, y }
}

// ── EA WMS GetFeatureInfo — returns 1m LiDAR elevation in metres, or null ───
async function fetchEAElevationOnce(endpoint, layer, lng, lat) {
  const { x, y } = toMercator(lat, lng)
  const half = 5  // 10 m × 10 m box → 1 m / pixel at WIDTH=HEIGHT=10
  const params = new URLSearchParams({
    SERVICE:      'WMS',
    VERSION:      '1.3.0',
    REQUEST:      'GetFeatureInfo',
    LAYERS:       layer,
    QUERY_LAYERS: layer,
    INFO_FORMAT:  'application/json',
    CRS:          'EPSG:3857',
    WIDTH:        '10',
    HEIGHT:       '10',
    BBOX:         `${x - half},${y - half},${x + half},${y + half}`,
    I:            '5',
    J:            '5',
  })

  const ctrl = new AbortController()
  const tid  = setTimeout(() => ctrl.abort(), EA_TIMEOUT_MS)
  try {
    const r = await fetch(`${endpoint}?${params}`, { signal: ctrl.signal })
    if (!r.ok) return null
    const data = await r.json()
    const elev = data.features?.[0]?.properties?.Elevation
    return typeof elev === 'number' ? elev : null
  } catch {
    return null
  } finally {
    clearTimeout(tid)
  }
}

async function fetchEAElevation(endpoint, layer, lng, lat) {
  for (let attempt = 0; attempt <= EA_RETRIES; attempt++) {
    const elev = await fetchEAElevationOnce(endpoint, layer, lng, lat)
    if (elev != null) return elev
    if (attempt < EA_RETRIES) {
      // Small back-off — most failures are transient rate-limit / 500s
      await new Promise(r => setTimeout(r, 120 * (attempt + 1)))
    }
  }
  return null
}

// ── Terrarium tile fallback (global, low-res) ───────────────────────────────
const tileCache    = new Map()
const tileInflight = new Map()
const TILE_CACHE_LIMIT = 100

function lruSet(map, key, value) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  if (map.size > TILE_CACHE_LIMIT) {
    const oldest = map.keys().next().value
    map.delete(oldest)
  }
}

function lngLatToTilePixel(lng, lat) {
  const n      = 1 << TERRARIUM_ZOOM
  const tileXf = (lng + 180) / 360 * n
  const latRad = lat * Math.PI / 180
  const tileYf = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n
  return {
    tileX: Math.floor(tileXf),
    tileY: Math.floor(tileYf),
    fx:    tileXf - Math.floor(tileXf),
    fy:    tileYf - Math.floor(tileYf),
  }
}

async function fetchTerrariumTile(x, y) {
  const key = `${TERRARIUM_ZOOM}/${x}/${y}`
  if (tileCache.has(key))    return tileCache.get(key)
  if (tileInflight.has(key)) return tileInflight.get(key)

  const promise = (async () => {
    const url = TERRARIUM_URL
      .replace('{z}', TERRARIUM_ZOOM)
      .replace('{x}', x)
      .replace('{y}', y)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url })

    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, 256, 256)

    lruSet(tileCache, key, data)
    tileInflight.delete(key)
    return data
  })()

  tileInflight.set(key, promise)
  return promise
}

function decodeTerrarium(data, px, py) {
  const i = (py * 256 + px) * 4
  return (data.data[i] * 256 + data.data[i + 1] + data.data[i + 2] / 256) - 32768
}

async function fetchTerrariumElevation(lng, lat) {
  const { tileX, tileY, fx, fy } = lngLatToTilePixel(lng, lat)
  const data = await fetchTerrariumTile(tileX, tileY)
  const px = fx * 256
  const py = fy * 256
  const x0 = Math.floor(px), x1 = Math.min(x0 + 1, 255)
  const y0 = Math.floor(py), y1 = Math.min(y0 + 1, 255)
  const dx = px - x0, dy = py - y0
  const e00 = decodeTerrarium(data, x0, y0)
  const e10 = decodeTerrarium(data, x1, y0)
  const e01 = decodeTerrarium(data, x0, y1)
  const e11 = decodeTerrarium(data, x1, y1)
  return e00 * (1 - dx) * (1 - dy)
       + e10 *      dx  * (1 - dy)
       + e01 * (1 - dx) *      dy
       + e11 *      dx  *      dy
}

// ── Distance ────────────────────────────────────────────────────────────────
export function haversine(lat1, lng1, lat2, lng2) {
  const R    = 6371000
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a    = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// ── Bounded-concurrency map ─────────────────────────────────────────────────
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let idx = 0
  await Promise.all(Array.from({ length: limit }, async () => {
    while (idx < items.length) {
      const i = idx++
      results[i] = await fn(items[i], i)
    }
  }))
  return results
}

// ── Adaptive sample count: enough points to resolve real terrain detail ─────
function pickSampleCount(distanceMeters) {
  // EA LiDAR is 1 m resolution. Sample ~ every 5–25 m, capped at 200 points
  // to keep the request count manageable while still showing rich detail.
  if (distanceMeters < 200)   return 60
  if (distanceMeters < 1000)  return 100
  if (distanceMeters < 5000)  return 150
  return 200
}

// ── Linear interpolation across null gaps ──────────────────────────────────
//
// When EA + Terrarium both fail for a stretch of samples, we don't want to
// drop those points and let the chart draw a long straight segment between
// the surviving rim values.  Instead we interpolate visually between the
// nearest valid neighbours so the curve shape is preserved, and tag the
// affected samples with source = 'interp' so the UI can warn the user.
function fillGaps(samples) {
  let firstValid = samples.findIndex(s => s.elevation != null)
  if (firstValid === -1) return samples
  let lastValid = samples.length - 1
  while (lastValid > firstValid && samples[lastValid].elevation == null) lastValid--

  // Pad leading nulls with the first valid value
  for (let i = 0; i < firstValid; i++) {
    samples[i] = { ...samples[i], elevation: samples[firstValid].elevation, source: 'interp' }
  }
  // Pad trailing nulls with the last valid value
  for (let i = lastValid + 1; i < samples.length; i++) {
    samples[i] = { ...samples[i], elevation: samples[lastValid].elevation, source: 'interp' }
  }
  // Interior gaps: linearly interpolate
  let i = firstValid + 1
  while (i <= lastValid) {
    if (samples[i].elevation != null) { i++; continue }
    let j = i
    while (j <= lastValid && samples[j].elevation == null) j++
    const a    = samples[i - 1].elevation
    const b    = samples[j].elevation
    const span = j - (i - 1)
    for (let k = i; k < j; k++) {
      const t = (k - (i - 1)) / span
      samples[k] = { ...samples[k], elevation: a + (b - a) * t, source: 'interp' }
    }
    i = j + 1
  }
  return samples
}

// ── Public API ──────────────────────────────────────────────────────────────
//
// Returns an array of { distance, elevation, lng, lat, source } where source
// is one of:
//   'ea'        — Environment Agency 1 m LiDAR (preferred)
//   'terrarium' — global ~30 m DEM fallback
//   'interp'    — linear interpolation across a gap of failed requests
//
// The array is dense (every requested point appears in the result) so the
// chart never has to bridge a gap with a long straight line.
export async function sampleElevationProfile(start, end, options = {}) {
  const { endpoint, layer, onProgress } = options
  const totalDist = haversine(start[1], start[0], end[1], end[0])
  const n         = options.n ?? pickSampleCount(totalDist)

  const points = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    return [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]
  })

  let done = 0
  // Concurrency 6 — gentle on the EA WMS to reduce rate-limit failures.
  const sampled = await mapWithConcurrency(points, 6, async ([lng, lat]) => {
    let elev = null
    let source = null
    if (endpoint && layer) {
      elev = await fetchEAElevation(endpoint, layer, lng, lat)
      if (elev != null) source = 'ea'
    }
    if (elev == null) {
      try {
        elev = await fetchTerrariumElevation(lng, lat)
        if (elev != null) source = 'terrarium'
      } catch { /* leave elev null */ }
    }
    onProgress?.(++done / points.length)
    return { elevation: elev, source }
  })

  const samples = points.map(([lng, lat], i) => ({
    distance:  (i / n) * totalDist,
    elevation: sampled[i].elevation,
    source:    sampled[i].source,
    lng, lat,
  }))

  return fillGaps(samples)
}
