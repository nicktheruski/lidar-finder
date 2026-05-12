/**
 * Sky-View Factor (proxy) — custom MapLibre raster tile protocol.
 *
 * True SVF requires a numeric DEM, which the EA WMS does not stream.  This
 * implementation derives a closely-related openness signal directly from the
 * EA hillshade by combining two-scale local relief residuals:
 *
 *   - Fine residual   (R≈30 px) — captures sharp scarps and pit walls
 *   - Coarse residual (R≈120 px) — captures broad bowl-shaped depressions
 *
 * The two are combined into an RGBA tile:
 *   - Magenta where both residuals are negative → enclosed pits / quarries
 *   - Cyan where both residuals are positive → mounds / spoil heaps
 *   - Subtle yellow on edges where signs disagree → scarps, breaks of slope
 *
 * URL template: svf://{strength}/{z}/{x}/{y}
 *
 * `strength` is a 1–10 integer that scales contrast.
 */

import maplibregl from 'maplibre-gl'

const HILLSHADE_ENDPOINT = 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wms'
const HILLSHADE_LAYER    = 'Lidar_Composite_Hillshade_DTM_1m'

const HALF_EQUATOR  = 20037508.342789244
const FINE_RADIUS   = 30
const COARSE_RADIUS = 120

function tileToBBox3857(z, x, y) {
  const tileSize = (HALF_EQUATOR * 2) / (1 << z)
  const minX = x * tileSize - HALF_EQUATOR
  const maxX = minX + tileSize
  const maxY = HALF_EQUATOR - y * tileSize
  const minY = maxY - tileSize
  return { minX, minY, maxX, maxY }
}

function buildHillshadeUrl(z, x, y) {
  const { minX, minY, maxX, maxY } = tileToBBox3857(z, x, y)
  const params = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap',
    LAYERS: HILLSHADE_LAYER, STYLES: '',
    FORMAT: 'image/png', TRANSPARENT: 'true',
    CRS: 'EPSG:3857', WIDTH: '256', HEIGHT: '256',
    BBOX: `${minX},${minY},${maxX},${maxY}`,
  })
  return `${HILLSHADE_ENDPOINT}?${params}`
}

function boxBlur(data, mask, width, height, radius) {
  const r   = Math.max(1, Math.round(radius))
  const tmp = new Float32Array(width * height)
  const cnt = new Float32Array(width * height)
  const out = new Float32Array(width * height)

  for (let y = 0; y < height; y++) {
    let sum = 0, count = 0
    for (let x = 0; x < width; x++) {
      const right = Math.min(x + r, width - 1)
      const ri = y * width + right
      if (mask[ri]) { sum += data[ri]; count++ }
      if (x - r - 1 >= 0) {
        const li = y * width + (x - r - 1)
        if (mask[li]) { sum -= data[li]; count-- }
      }
      tmp[y * width + x] = count > 0 ? sum / count : 0
      cnt[y * width + x] = count
    }
  }

  for (let x = 0; x < width; x++) {
    let sum = 0, count = 0
    for (let y = 0; y < height; y++) {
      const bottom = Math.min(y + r, height - 1)
      const bi = bottom * width + x
      if (cnt[bi] > 0) { sum += tmp[bi]; count++ }
      if (y - r - 1 >= 0) {
        const ti = (y - r - 1) * width + x
        if (cnt[ti] > 0) { sum -= tmp[ti]; count-- }
      }
      out[y * width + x] = count > 0 ? sum / count : 0
    }
  }
  return out
}

let registered = false

export function registerSvfProtocol() {
  if (registered) return
  registered = true

  maplibregl.addProtocol('svf', async (params, abortController) => {
    const m = params.url.match(/^svf:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/)
    if (!m) throw new Error(`Invalid SVF URL: ${params.url}`)
    const [, strength, z, x, y] = m.map(Number)

    const response = await fetch(buildHillshadeUrl(z, x, y), { signal: abortController.signal })
    if (!response.ok) throw new Error(`EA hillshade HTTP ${response.status}`)

    const blob   = await response.blob()
    const bitmap = await createImageBitmap(blob)

    const src = new OffscreenCanvas(256, 256)
    const ctx = src.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, 256, 256)

    const gray = new Float32Array(256 * 256)
    const mask = new Uint8Array(256 * 256)
    for (let i = 0; i < 256 * 256; i++) {
      const a = data[i * 4 + 3]
      if (a < 8) { mask[i] = 0; gray[i] = 0; continue }
      mask[i] = 1
      gray[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3
    }

    let anyData = false
    for (let i = 0; i < mask.length; i++) { if (mask[i]) { anyData = true; break } }
    if (!anyData) return { data: await blob.arrayBuffer() }

    const fine   = boxBlur(gray, mask, 256, 256, FINE_RADIUS)
    const coarse = boxBlur(gray, mask, 256, 256, COARSE_RADIUS)

    const out = new Uint8ClampedArray(256 * 256 * 4)
    const k   = strength * 1.5
    for (let i = 0; i < 256 * 256; i++) {
      if (!mask[i]) { out[i * 4 + 3] = 0; continue }
      const dF = gray[i] - fine[i]      // sign-preserving fine residual
      const dC = gray[i] - coarse[i]    // sign-preserving coarse residual

      // Sign agreement: -1 (both neg = pit) … 0 (edge) … 1 (both pos = mound)
      const sFine  = Math.tanh(dF / 12)
      const sCoarse= Math.tanh(dC / 18)
      const sign   = sFine * sCoarse > 0 ? Math.sign(sFine) : 0
      const mag    = Math.min(255, (Math.abs(dF) + Math.abs(dC)) * k * 0.6)

      let r, g, b, a
      if (sign < 0) {
        // Pit / quarry — magenta-red
        r = 240; g = 50; b = 130; a = mag
      } else if (sign > 0) {
        // Mound / spoil — cyan-green
        r = 70; g = 220; b = 200; a = mag * 0.85
      } else {
        // Edge / scarp — yellow, weaker
        r = 240; g = 220; b = 70; a = mag * 0.55
      }
      out[i * 4]     = r
      out[i * 4 + 1] = g
      out[i * 4 + 2] = b
      out[i * 4 + 3] = a
    }

    const dst    = new OffscreenCanvas(256, 256)
    const dstCtx = dst.getContext('2d')
    dstCtx.putImageData(new ImageData(out, 256, 256), 0, 0)
    const outBlob = await dst.convertToBlob({ type: 'image/png' })
    return { data: await outBlob.arrayBuffer() }
  })
}
