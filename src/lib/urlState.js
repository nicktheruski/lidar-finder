/**
 * URL hash ↔ app state.
 *
 * Encodes the current view + key layer state in `location.hash` so a link
 * round-trips a complete reproducible scene.
 *
 * Format (URL-safe):  #v=1&m=lat,lng,zoom,bearing,pitch&layer=dtm&ds=composite
 *                     &sun=315&lrm=1,50,0.85&svf=0&slope=1,0.7&os=0,os6inch2nd,0.7
 *                     &mh=0&ct=0,10&bm=esri-imagery
 *
 * Missing keys fall back to defaults.
 */

const VERSION = 1

export function readUrlState() {
  if (typeof location === 'undefined' || !location.hash) return null
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
  const params = new URLSearchParams(hash)
  if (parseInt(params.get('v'), 10) !== VERSION) return null

  const out = {}
  const m = params.get('m')?.split(',').map(Number)
  if (m && m.length >= 3 && m.every(Number.isFinite)) {
    out.view = { lat: m[0], lng: m[1], zoom: m[2], bearing: m[3] ?? 0, pitch: m[4] ?? 0 }
  }
  if (params.has('layer')) out.lidarLayer   = params.get('layer')
  if (params.has('ds'))    out.lidarDataset = params.get('ds')
  if (params.has('sun'))   out.sunAzimuth   = parseFloat(params.get('sun'))
  if (params.has('lrm')) {
    const [enabled, radius, opacity] = params.get('lrm').split(',').map(Number)
    out.lrmEnabled = !!enabled
    if (Number.isFinite(radius))  out.lrmRadius  = radius
    if (Number.isFinite(opacity)) out.lrmOpacity = opacity
  }
  if (params.has('svf')) {
    const [enabled, opacity, strength] = params.get('svf').split(',').map(Number)
    out.svfEnabled = !!enabled
    if (Number.isFinite(opacity))  out.svfOpacity  = opacity
    if (Number.isFinite(strength)) out.svfStrength = strength
  }
  if (params.has('slope')) {
    const [enabled, opacity] = params.get('slope').split(',').map(Number)
    out.slopeOverlay = !!enabled
    if (Number.isFinite(opacity)) out.slopeOpacity = opacity
  }
  if (params.has('os')) {
    const parts = params.get('os').split(',')
    out.osOverlayEnabled = parts[0] === '1'
    if (parts[1]) out.osSeriesId       = parts[1]
    if (parts[2]) out.osOverlayOpacity = parseFloat(parts[2])
  }
  if (params.has('mh')) {
    const [enabled, opacity] = params.get('mh').split(',').map(Number)
    out.multiHillshade = !!enabled
    if (Number.isFinite(opacity)) out.multiHillshadeOpacity = opacity
  }
  if (params.has('ct')) {
    const [enabled, interval] = params.get('ct').split(',').map(Number)
    out.contoursEnabled = !!enabled
    if (Number.isFinite(interval)) out.contourInterval = interval
  }
  if (params.has('bm')) out.basemap = params.get('bm')
  if (params.has('t3'))  out.terrain3D = params.get('t3') === '1'
  return out
}

const fmt = n => Number(n.toFixed(5)).toString()

export function writeUrlState(s) {
  if (typeof location === 'undefined') return
  const params = new URLSearchParams()
  params.set('v', String(VERSION))
  if (s.view) {
    const { lat, lng, zoom, bearing = 0, pitch = 0 } = s.view
    params.set('m', [fmt(lat), fmt(lng), Number(zoom.toFixed(2)), Math.round(bearing), Math.round(pitch)].join(','))
  }
  if (s.lidarLayer)         params.set('layer', s.lidarLayer)
  if (s.lidarDataset)       params.set('ds',    s.lidarDataset)
  if (s.sunAzimuth != null) params.set('sun',   String(Math.round(s.sunAzimuth)))
  params.set('lrm',   `${s.lrmEnabled ? 1 : 0},${s.lrmRadius ?? 50},${fmt(s.lrmOpacity ?? 0.85)}`)
  params.set('svf',   `${s.svfEnabled ? 1 : 0},${fmt(s.svfOpacity ?? 0.8)},${s.svfStrength ?? 5}`)
  params.set('slope', `${s.slopeOverlay ? 1 : 0},${fmt(s.slopeOpacity ?? 0.7)}`)
  params.set('os',    `${s.osOverlayEnabled ? 1 : 0},${s.osSeriesId ?? ''},${fmt(s.osOverlayOpacity ?? 0.7)}`)
  params.set('mh',    `${s.multiHillshade ? 1 : 0},${fmt(s.multiHillshadeOpacity ?? 0.6)}`)
  params.set('ct',    `${s.contoursEnabled ? 1 : 0},${s.contourInterval ?? 10}`)
  params.set('bm',    s.basemap ?? 'esri-imagery')
  params.set('t3',    s.terrain3D ? '1' : '0')

  const hash = '#' + params.toString()
  if (location.hash !== hash) {
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`)
  }
}

/** Copy a snapshot of the current URL to the clipboard. */
export async function copyShareLink() {
  try {
    await navigator.clipboard.writeText(location.href)
    return true
  } catch {
    return false
  }
}
