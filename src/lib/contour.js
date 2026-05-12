/**
 * Contour generator — produces GeoJSON contours from Terrarium DEM tiles.
 *
 * Marching-squares is run on a 65×65 sample grid extracted from one tile plus
 * one row/column of overlap from the right and bottom neighbours to avoid
 * seams.  Output features have an `ele` (elevation in metres) and a `major`
 * flag (1 if level is a multiple of `interval × 5`).
 *
 * Used by MapContainer's contours overlay: visible tiles at z 11–14 are
 * fetched in parallel on every moveend and merged into a single GeoJSON
 * source, which MapLibre styles as line layers.
 */

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'

const tileBitmapCache = new Map()
const TILE_CACHE_LIMIT = 200

function lruSet(map, key, value) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  if (map.size > TILE_CACHE_LIMIT) {
    const oldest = map.keys().next().value
    map.delete(oldest)
  }
}

async function fetchTerrariumGrid(z, x, y, signal) {
  const key = `${z}/${x}/${y}`
  if (tileBitmapCache.has(key)) return tileBitmapCache.get(key)
  const url = TERRARIUM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y)
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Terrarium HTTP ${response.status}`)
  const blob   = await response.blob()
  const bitmap = await createImageBitmap(blob)
  const c = new OffscreenCanvas(256, 256)
  const ctx = c.getContext('2d')
  ctx.drawImage(bitmap, 0, 0)
  const { data } = ctx.getImageData(0, 0, 256, 256)
  const elev = new Float32Array(256 * 256)
  for (let i = 0; i < 256 * 256; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    elev[i] = (r * 256 + g + b / 256) - 32768
  }
  lruSet(tileBitmapCache, key, elev)
  return elev
}

function tileToLngLat(z, tx, ty, fx, fy) {
  const n   = 1 << z
  const lng = ((tx + fx) / n) * 360 - 180
  const ny  = Math.PI - 2 * Math.PI * (ty + fy) / n
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(ny) - Math.exp(-ny)))
  return [lng, lat]
}

const STRIDE = 4
const GRID   = 256 / STRIDE   // 64

function buildSampleGrid(centre, right, below, corner) {
  const grid = new Float32Array((GRID + 1) * (GRID + 1))
  for (let j = 0; j <= GRID; j++) {
    for (let i = 0; i <= GRID; i++) {
      let src, sx, sy
      if (i < GRID && j < GRID)                       { src = centre; sx = i * STRIDE;     sy = j * STRIDE }
      else if (i === GRID && j < GRID && right)       { src = right;  sx = 0;              sy = j * STRIDE }
      else if (j === GRID && i < GRID && below)       { src = below;  sx = i * STRIDE;     sy = 0 }
      else if (i === GRID && j === GRID && corner)    { src = corner; sx = 0;              sy = 0 }
      else                                            { src = centre; sx = Math.min(255, i * STRIDE); sy = Math.min(255, j * STRIDE) }
      grid[j * (GRID + 1) + i] = src[sy * 256 + sx]
    }
  }
  return grid
}

function marchingSquares(grid, level) {
  const segs = []
  const w = GRID + 1
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const tl = grid[j       * w + i]
      const tr = grid[j       * w + i + 1]
      const br = grid[(j + 1) * w + i + 1]
      const bl = grid[(j + 1) * w + i]
      let code = 0
      if (tl >= level) code |= 8
      if (tr >= level) code |= 4
      if (br >= level) code |= 2
      if (bl >= level) code |= 1
      if (code === 0 || code === 15) continue

      const lerp = (a, b, ai, aj, bi, bj) => {
        const t = (level - a) / (b - a)
        return [ai + (bi - ai) * t, aj + (bj - aj) * t]
      }
      const top    = () => lerp(tl, tr, i,     j,     i + 1, j)
      const right_ = () => lerp(tr, br, i + 1, j,     i + 1, j + 1)
      const bottom = () => lerp(bl, br, i,     j + 1, i + 1, j + 1)
      const left   = () => lerp(tl, bl, i,     j,     i,     j + 1)

      const push = (a, b) => segs.push([a, b])
      switch (code) {
        case 1:  case 14: push(left(),   bottom()); break
        case 2:  case 13: push(bottom(), right_()); break
        case 3:  case 12: push(left(),   right_()); break
        case 4:  case 11: push(top(),    right_()); break
        case 6:  case 9:  push(top(),    bottom()); break
        case 7:  case 8:  push(top(),    left());   break
        case 5:           push(left(), top()); push(right_(), bottom()); break
        case 10:          push(top(),  right_()); push(left(),   bottom()); break
      }
    }
  }
  return segs
}

function stitch(segs) {
  const out  = []
  const used = new Uint8Array(segs.length)
  const key  = ([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`
  const startMap = new Map()
  const endMap   = new Map()
  segs.forEach((s, i) => {
    if (!startMap.has(key(s[0]))) startMap.set(key(s[0]), [])
    if (!endMap.has(key(s[1])))   endMap.set(key(s[1]),   [])
    startMap.get(key(s[0])).push(i)
    endMap.get(key(s[1])).push(i)
  })
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue
    used[i] = 1
    const line = [segs[i][0], segs[i][1]]
    while (true) {
      const k    = key(line[line.length - 1])
      const cand = startMap.get(k)?.find(idx => !used[idx])
      if (cand == null) break
      used[cand] = 1
      line.push(segs[cand][1])
    }
    while (true) {
      const k    = key(line[0])
      const cand = endMap.get(k)?.find(idx => !used[idx])
      if (cand == null) break
      used[cand] = 1
      line.unshift(segs[cand][0])
    }
    out.push(line)
  }
  return out
}

/**
 * Build a contour FeatureCollection for one tile.
 * @returns { type: 'FeatureCollection', features: [...] }
 */
export async function fetchContourTile(z, x, y, interval, signal) {
  if (z < 11) return { type: 'FeatureCollection', features: [] }

  const [centre, right, below, corner] = await Promise.all([
    fetchTerrariumGrid(z, x,     y,     signal),
    fetchTerrariumGrid(z, x + 1, y,     signal).catch(() => null),
    fetchTerrariumGrid(z, x,     y + 1, signal).catch(() => null),
    fetchTerrariumGrid(z, x + 1, y + 1, signal).catch(() => null),
  ])

  const grid = buildSampleGrid(centre, right, below, corner)

  let min = Infinity, max = -Infinity
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    if (v < min) min = v
    if (v > max) max = v
  }

  const features = []
  if (max - min > interval * 0.25) {
    const lo = Math.ceil(min / interval) * interval
    for (let level = lo; level <= max; level += interval) {
      const segs = marchingSquares(grid, level)
      if (!segs.length) continue
      const lines = stitch(segs)
      for (const line of lines) {
        if (line.length < 2) continue
        const coords = line.map(([gx, gy]) =>
          tileToLngLat(z, x, y, gx / GRID, gy / GRID)
        )
        features.push({
          type: 'Feature',
          properties: {
            ele:   level,
            major: level % (interval * 5) === 0 ? 1 : 0,
          },
          geometry: { type: 'LineString', coordinates: coords },
        })
      }
    }
  }

  return { type: 'FeatureCollection', features }
}

/**
 * Pick a sensible tile zoom for the given map zoom (clamped to where
 * Terrarium has useful resolution at UK latitudes).
 */
export function contourTileZoom(mapZoom) {
  return Math.max(11, Math.min(13, Math.floor(mapZoom)))
}

/**
 * Fetch contours for all tiles within a LngLatBounds and merge into one FC.
 * Returns null if the area is too large (>25 tiles) to avoid a thundering herd.
 */
export async function fetchContoursForBounds(bounds, mapZoom, interval, signal) {
  const z = contourTileZoom(mapZoom)
  const n = 1 << z
  const lng2tile = (lng) => ((lng + 180) / 360) * n
  const lat2tile = (lat) => {
    const r = lat * Math.PI / 180
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n
  }
  const minX = Math.floor(lng2tile(bounds.getWest()))
  const maxX = Math.floor(lng2tile(bounds.getEast()))
  const minY = Math.floor(lat2tile(bounds.getNorth()))
  const maxY = Math.floor(lat2tile(bounds.getSouth()))

  const tiles = []
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      tiles.push([z, x, y])
    }
  }
  if (tiles.length > 25) return null

  const all = { type: 'FeatureCollection', features: [] }
  await Promise.all(tiles.map(async ([z, x, y]) => {
    try {
      const fc = await fetchContourTile(z, x, y, interval, signal)
      all.features.push(...fc.features)
    } catch { /* skip */ }
  }))
  return all
}
