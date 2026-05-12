/**
 * Basemap catalogue for the left (comparison) map.
 *
 * Each basemap entry produces a single MapLibre style with one raster source
 * and one raster layer.  Switching basemap rebuilds the left map's style; all
 * overlays (NLS, profile line, finds, sun bearing) are re-applied afterwards.
 */

export const BASEMAPS = [
  {
    id:       'esri-imagery',
    label:    'Aerial — Esri',
    desc:     'Esri / Maxar high-resolution satellite imagery',
    tiles:    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: '© Esri, Maxar, Earthstar Geographics',
  },
  {
    id:       'esri-topo',
    label:    'Topographic — Esri',
    desc:     'Shaded-relief topographic basemap with roads & contours',
    tiles:    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: '© Esri, USGS, NOAA',
  },
  {
    id:       'esri-street',
    label:    'Street — Esri',
    desc:     'Detailed street map for orientation',
    tiles:    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: '© Esri, HERE',
  },
  {
    id:       'osm',
    label:    'OpenStreetMap',
    desc:     'Community-mapped streets, footpaths, and place names',
    tiles:    ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '© OpenStreetMap contributors',
  },
  {
    id:       'opentopo',
    label:    'OpenTopoMap',
    desc:     'OSM-derived topographic map with elevation contours',
    tiles:    ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
               'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
               'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'],
    maxzoom:  17,
    attribution: '© OpenTopoMap (CC-BY-SA) © OpenStreetMap contributors',
  },
  {
    id:       'carto-dark',
    label:    'Carto Dark',
    desc:     'Minimal dark basemap — high contrast for analytical overlays',
    tiles:    ['https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'],
    attribution: '© CARTO © OpenStreetMap contributors',
  },
  {
    id:       'carto-light',
    label:    'Carto Light',
    desc:     'Minimal light basemap',
    tiles:    ['https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png'],
    attribution: '© CARTO © OpenStreetMap contributors',
  },
]

export function basemapById(id) {
  return BASEMAPS.find(b => b.id === id) ?? BASEMAPS[0]
}

export function buildBasemapStyle(id) {
  const bm = basemapById(id)
  return {
    version: 8,
    sources: {
      basemap: {
        type:        'raster',
        tiles:       bm.tiles,
        tileSize:    256,
        maxzoom:     bm.maxzoom ?? 19,
        attribution: bm.attribution,
      },
    },
    layers: [{ id: 'basemap-layer', type: 'raster', source: 'basemap' }],
  }
}
