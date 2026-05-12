/**
 * Volume estimation for a polygon find.
 *
 * Approach:
 *   1. Compute the polygon's planar area (Shoelace on Mercator coords).
 *   2. Sample N elevations along the perimeter — median = "reference level"
 *      (the natural ground surface had the pit not been excavated).
 *   3. Sample a regular grid of M×M points inside the polygon.
 *   4. Excavated volume   = Σ max(ref - z, 0) × cellArea
 *      Fill / mound volume = Σ max(z - ref, 0) × cellArea
 *
 * Elevation sampling uses the EA WMS GetFeatureInfo endpoint passed in.
 *
 * The result is approximate — accuracy depends on grid resolution and how
 * representative the perimeter is of "natural" ground.
 */

import { haversine } from './elevation'

function toMercator(lat, lng) {
  const x = lng * 20037508.34 / 180
  const y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (Math.PI / 180) * 20037508.34 / 180
  return { x, y }
}

function polygonAreaM2(ring) {
  // Equirectangular approximation centred on polygon centroid. Good enough at
  // UK latitudes for areas up to a few km².
  let cLat = 0, cLng = 0
  for (const [lng, lat] of ring) { cLat += lat; cLng += lng }
  cLat /= ring.length; cLng /= ring.length
  const mPerDegLat = 111320
  const mPerDegLng = 111320 * Math.cos(cLat * Math.PI / 180)
  let area = 0
  for (let i = 0; i < ring.length; i++) {
    const [lng1, lat1] = ring[i]
    const [lng2, lat2] = ring[(i + 1) % ring.length]
    const x1 = (lng1 - cLng) * mPerDegLng, y1 = (lat1 - cLat) * mPerDegLat
    const x2 = (lng2 - cLng) * mPerDegLng, y2 = (lat2 - cLat) * mPerDegLat
    area += x1 * y2 - x2 * y1
  }
  return Math.abs(area) / 2
}

function pointInPolygon(lng, lat, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    const intersect = ((yi > lat) !== (yj > lat))
      && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

async function fetchEAElevation(endpoint, layer, lng, lat, signal) {
  const { x, y } = toMercator(lat, lng)
  const half = 5
  const params = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo',
    LAYERS: layer, QUERY_LAYERS: layer,
    INFO_FORMAT: 'application/json', CRS: 'EPSG:3857',
    WIDTH: '10', HEIGHT: '10',
    BBOX: `${x - half},${y - half},${x + half},${y + half}`,
    I: '5', J: '5',
  })
  try {
    const r = await fetch(`${endpoint}?${params}`, { signal })
    if (!r.ok) return null
    const data = await r.json()
    const e = data.features?.[0]?.properties?.Elevation
    return typeof e === 'number' ? e : null
  } catch { return null }
}

async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) }
  }))
  return out
}

function median(arr) {
  const a = arr.slice().sort((x, y) => x - y)
  const n = a.length
  if (n === 0) return null
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2
}

/**
 * Estimate excavated and fill volumes for a polygon.
 *
 * @param ring     [[lng,lat], ...] (unclosed)
 * @param options  { endpoint, layer, gridSize?, perimSamples?, onProgress? }
 * @returns        { excavated, fill, refElev, samples, areaM2 }
 *                 volumes in m³, refElev in m
 */
export async function estimateVolume(ring, options) {
  const { endpoint, layer, gridSize = 24, perimSamples = 32, onProgress } = options
  if (ring.length < 3) throw new Error('Polygon needs at least 3 points')

  const areaM2 = polygonAreaM2(ring)

  // Perimeter samples
  const perim = []
  let totalPerim = 0
  for (let i = 0; i < ring.length; i++) {
    totalPerim += haversine(ring[i][1], ring[i][0],
      ring[(i + 1) % ring.length][1], ring[(i + 1) % ring.length][0])
  }
  for (let i = 0; i < perimSamples; i++) {
    const t = (i / perimSamples) * totalPerim
    let acc = 0
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j], b = ring[(j + 1) % ring.length]
      const seg = haversine(a[1], a[0], b[1], b[0])
      if (acc + seg >= t) {
        const f = (t - acc) / seg
        perim.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
        break
      }
      acc += seg
    }
  }

  // Bounding box for grid sampling
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }

  const gridPts = []
  for (let j = 0; j < gridSize; j++) {
    for (let i = 0; i < gridSize; i++) {
      const lng = minLng + (i + 0.5) / gridSize * (maxLng - minLng)
      const lat = minLat + (j + 0.5) / gridSize * (maxLat - minLat)
      if (pointInPolygon(lng, lat, ring)) gridPts.push([lng, lat])
    }
  }

  const totalCalls = perim.length + gridPts.length
  let done = 0
  const tick = () => { done++; onProgress?.(done / totalCalls) }

  const perimElevs = await mapWithConcurrency(perim, 6, async ([lng, lat]) => {
    const e = await fetchEAElevation(endpoint, layer, lng, lat); tick(); return e
  })
  const gridElevs = await mapWithConcurrency(gridPts, 6, async ([lng, lat]) => {
    const e = await fetchEAElevation(endpoint, layer, lng, lat); tick(); return e
  })

  const refElev = median(perimElevs.filter(e => e != null))
  if (refElev == null) throw new Error('No elevation data available for perimeter')

  const cellArea = areaM2 / Math.max(1, gridPts.length)
  let excavated = 0, fill = 0, sampled = 0
  for (const e of gridElevs) {
    if (e == null) continue
    sampled++
    const d = refElev - e
    if (d > 0) excavated += d * cellArea
    else        fill      += -d * cellArea
  }

  return {
    excavated,
    fill,
    refElev,
    areaM2,
    samples:  sampled,
    attempts: gridPts.length,
  }
}
