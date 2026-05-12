/**
 * Finds — user-marked features (points or polygons) representing potential
 * quarries, earthworks, or other archaeological discoveries.
 *
 * Each find has:
 *   id        — unique string
 *   type      — 'point' | 'polygon'
 *   coords    — [lng, lat] (point) | [[lng, lat], ...] (polygon, unclosed)
 *   name      — short label
 *   notes     — free text
 *   color     — CSS hex (#rrggbb)
 *   createdAt — ISO timestamp
 *   volume    — { excavated, fill, refElev } | null   (polygon only, computed lazily)
 */

const STORAGE_KEY = 'lidar-finds'

export const FIND_COLORS = [
  { id: '#f43f5e', label: 'Red'    },
  { id: '#f97316', label: 'Orange' },
  { id: '#facc15', label: 'Yellow' },
  { id: '#22c55e', label: 'Green'  },
  { id: '#06b6d4', label: 'Cyan'   },
  { id: '#a855f7', label: 'Purple' },
]

export function loadFinds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export function saveFinds(finds) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(finds)) }
  catch (err) { console.warn('Could not persist finds:', err) }
}

export function makeFind(partial) {
  return {
    id:        Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name:      'Untitled find',
    notes:     '',
    color:     FIND_COLORS[0].id,
    createdAt: new Date().toISOString(),
    volume:    null,
    ...partial,
  }
}

/** Convert finds → GeoJSON FeatureCollection for the map source. */
export function findsToGeoJSON(finds) {
  return {
    type: 'FeatureCollection',
    features: finds.map(f => ({
      type: 'Feature',
      properties: {
        id:    f.id,
        name:  f.name,
        notes: f.notes,
        color: f.color,
        type:  f.type,
      },
      geometry: f.type === 'point'
        ? { type: 'Point', coordinates: f.coords }
        : { type: 'Polygon', coordinates: [[...f.coords, f.coords[0]]] },
    })),
  }
}

/** Trigger a browser download of the finds as a .geojson file. */
export function exportGeoJSON(finds) {
  const fc   = findsToGeoJSON(finds)
  const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' })
  triggerDownload(blob, `lidar-finds-${stamp()}.geojson`)
}

/** Trigger a download of the finds as KML for Google Earth. */
export function exportKML(finds) {
  const placemarks = finds.map(f => {
    const desc = escapeXml(f.notes || '')
    const name = escapeXml(f.name)
    const color = kmlColor(f.color)
    if (f.type === 'point') {
      return `<Placemark>
  <name>${name}</name>
  <description>${desc}</description>
  <Style><IconStyle><color>${color}</color></IconStyle></Style>
  <Point><coordinates>${f.coords[0]},${f.coords[1]},0</coordinates></Point>
</Placemark>`
    }
    const ring = [...f.coords, f.coords[0]].map(([lng, lat]) => `${lng},${lat},0`).join(' ')
    return `<Placemark>
  <name>${name}</name>
  <description>${desc}</description>
  <Style>
    <LineStyle><color>${color}</color><width>2</width></LineStyle>
    <PolyStyle><color>4d${color.slice(2)}</color></PolyStyle>
  </Style>
  <Polygon><outerBoundaryIs><LinearRing><coordinates>${ring}</coordinates></LinearRing></outerBoundaryIs></Polygon>
</Placemark>`
  }).join('\n')

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>LiDAR Finds</name>
${placemarks}
</Document>
</kml>`
  triggerDownload(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }), `lidar-finds-${stamp()}.kml`)
}

function escapeXml(s) {
  return s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))
}

function kmlColor(hex) {
  // KML expects aabbggrr
  const r = hex.slice(1, 3), g = hex.slice(3, 5), b = hex.slice(5, 7)
  return `ff${b}${g}${r}`
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a   = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function stamp() {
  const d = new Date()
  const pad = n => n.toString().padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
}
