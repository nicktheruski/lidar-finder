/**
 * Local Relief Model — custom MapLibre raster tile protocol.
 *
 * Source: Environment Agency 1 m LiDAR hillshade tile (same WMS layer the
 * right-hand map already renders).  For each tile we:
 *
 *  1. Fetch the EA hillshade PNG at the tile's bbox in EPSG:3857
 *  2. Convert it to grayscale
 *  3. Box-blur it (radius = "blurRadius" pixels at 256-tile resolution)
 *  4. Subtract blurred from original → high-pass residual that emphasises
 *     micro-relief features that get washed out by the broad hillshade
 *  5. Output as black/white on transparent so it overlays additively on
 *     the underlying LiDAR view
 *
 * URL template used by MapLibre:  lrm://{blurRadius}/{z}/{x}/{y}
 */

import maplibregl from 'maplibre-gl'

const HILLSHADE_ENDPOINT = 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wms'
const HILLSHADE_LAYER    = 'Lidar_Composite_Hillshade_DTM_1m'

const HALF_EQUATOR = 20037508.342789244

// ---------------------------------------------------------------------------
// Tile coords → EPSG:3857 bbox
// ---------------------------------------------------------------------------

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
    SERVICE:     'WMS',
    VERSION:     '1.3.0',
    REQUEST:     'GetMap',
    LAYERS:      HILLSHADE_LAYER,
    STYLES:      '',
    FORMAT:      'image/png',
    TRANSPARENT: 'true',
    CRS:         'EPSG:3857',
    WIDTH:       '256',
    HEIGHT:      '256',
    BBOX:        `${minX},${minY},${maxX},${maxY}`,
  })
  return `${HILLSHADE_ENDPOINT}?${params}`
}

// ---------------------------------------------------------------------------
// Separable box blur (skips transparent / no-data pixels)
// ---------------------------------------------------------------------------

function boxBlur(data, mask, width, height, radius) {
  const r   = Math.max(1, Math.round(radius))
  const tmp = new Float32Array(width * height)
  const cnt = new Float32Array(width * height)
  const out = new Float32Array(width * height)

  // Horizontal pass with running sum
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

  // Vertical pass on horizontal result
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

// ---------------------------------------------------------------------------
// Protocol registration
// ---------------------------------------------------------------------------

let registered = false

export function registerLrmProtocol() {
  if (registered) return
  registered = true

  maplibregl.addProtocol('lrm', async (params, abortController) => {
    const m = params.url.match(/^lrm:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/)
    if (!m) throw new Error(`Invalid LRM URL: ${params.url}`)
    const [, blurRadius, z, x, y] = m.map(Number)

    // Fetch the EA hillshade tile
    const response = await fetch(buildHillshadeUrl(z, x, y), { signal: abortController.signal })
    if (!response.ok) throw new Error(`EA hillshade HTTP ${response.status}`)

    const blob   = await response.blob()
    const bitmap = await createImageBitmap(blob)

    const src = new OffscreenCanvas(256, 256)
    const ctx = src.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, 256, 256)

    // Decode → grayscale + opacity mask (out-of-coverage pixels are transparent)
    const gray = new Float32Array(256 * 256)
    const mask = new Uint8Array(256 * 256)
    for (let i = 0; i < 256 * 256; i++) {
      const a = data[i * 4 + 3]
      if (a < 8) { mask[i] = 0; gray[i] = 0; continue }
      mask[i] = 1
      gray[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3
    }

    // Empty tile → return as-is
    let anyData = false
    for (let i = 0; i < mask.length; i++) { if (mask[i]) { anyData = true; break } }
    if (!anyData) {
      return { data: await blob.arrayBuffer() }
    }

    // High-pass: residual = original − blurred
    const blurred = boxBlur(gray, mask, 256, 256, blurRadius)

    // Render residual as black/white on transparent.  Positive (brighter than
    // surroundings) → white, negative → black, opacity ∝ |residual|.
    // Amount controls the contrast multiplier.
    const amount = 5
    const out = new Uint8ClampedArray(256 * 256 * 4)
    for (let i = 0; i < 256 * 256; i++) {
      if (!mask[i]) { out[i * 4 + 3] = 0; continue }
      const d   = gray[i] - blurred[i]
      const mag = Math.min(255, Math.abs(d) * amount)
      const v   = d > 0 ? 255 : 0
      out[i * 4]     = v
      out[i * 4 + 1] = v
      out[i * 4 + 2] = v
      out[i * 4 + 3] = mag
    }

    const dst    = new OffscreenCanvas(256, 256)
    const dstCtx = dst.getContext('2d')
    dstCtx.putImageData(new ImageData(out, 256, 256), 0, 0)
    const outBlob = await dst.convertToBlob({ type: 'image/png' })

    return { data: await outBlob.arrayBuffer() }
  })
}
