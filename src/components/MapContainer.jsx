import { useEffect, useRef, useCallback, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { DATASETS } from './YearTimeline'
import { NLS_SERIES } from '../lib/nlsSeries'
import { buildBasemapStyle, basemapById } from '../lib/basemaps'
import { findsToGeoJSON } from '../lib/finds'
import { fetchContoursForBounds } from '../lib/contour'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const INITIAL_CENTER  = [-3.1, 54.45]
const INITIAL_ZOOM    = 11
const INITIAL_PITCH   = 0
const INITIAL_BEARING = 0

const TERRAIN_TILES =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function resolveConfig(lidarLayer, lidarDataset) {
  const ds      = DATASETS.find(d => d.id === lidarDataset) ?? DATASETS[0]
  const surface = lidarLayer === 'dsm' && ds.dsm ? ds.dsm : ds.dtm
  return surface
}

function buildWmsTileUrl(endpoint, layerName) {
  const params = new URLSearchParams({
    SERVICE:     'WMS',
    VERSION:     '1.3.0',
    REQUEST:     'GetMap',
    LAYERS:      layerName,
    STYLES:      '',
    FORMAT:      'image/png',
    TRANSPARENT: 'true',
    CRS:         'EPSG:3857',
    WIDTH:       '256',
    HEIGHT:      '256',
  })
  return `${endpoint}?${params.toString()}&BBOX={bbox-epsg-3857}`
}

function buildLidarStyle(lidarLayer, lidarDataset, opacity) {
  const cfg = resolveConfig(lidarLayer, lidarDataset)
  return {
    version: 8,
    sources: {
      'carto-dark': {
        type:        'raster',
        tiles:       ['https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'],
        tileSize:    256,
        attribution: '© CARTO © OpenStreetMap contributors',
      },
      'lidar-wms': {
        type:        'raster',
        tiles:       [buildWmsTileUrl(cfg.endpoint, cfg.hillshadeLayer)],
        tileSize:    256,
        attribution: '© Environment Agency',
      },
      'terrain-rgb': {
        type:     'raster-dem',
        tiles:    [TERRAIN_TILES],
        tileSize: 256,
        encoding: 'terrarium',
      },
    },
    layers: [
      { id: 'base-layer',  type: 'raster', source: 'carto-dark' },
      {
        id:     'lidar-layer',
        type:   'raster',
        source: 'lidar-wms',
        paint:  { 'raster-opacity': opacity },
      },
    ],
  }
}

// ---------------------------------------------------------------------------
// Overlay helpers
// ---------------------------------------------------------------------------

const MAX_NLS_SOURCES = 3

function applyNlsOverlay(map, enabled, seriesId, opacity) {
  for (let i = 0; i < MAX_NLS_SOURCES; i++) {
    if (map.getLayer(`nls-layer-${i}`))   map.removeLayer(`nls-layer-${i}`)
    if (map.getSource(`nls-source-${i}`)) map.removeSource(`nls-source-${i}`)
  }
  if (!enabled) return
  const series = NLS_SERIES.find(s => s.id === seriesId)
  if (!series) return
  series.sources.forEach((src, i) => {
    map.addSource(`nls-source-${i}`, {
      type:        'raster',
      tiles:       [src.url],
      tileSize:    256,
      minzoom:     1,
      maxzoom:     series.maxzoom,
      attribution: '© <a href="https://maps.nls.uk">National Library of Scotland</a>',
    })
    map.addLayer({
      id:     `nls-layer-${i}`,
      type:   'raster',
      source: `nls-source-${i}`,
      paint:  { 'raster-opacity': opacity },
    })
  })
}

function applyProfileLine(map, profileLine) {
  ;['profile-line', 'profile-start', 'profile-end'].forEach(id => {
    if (map.getLayer(id)) map.removeLayer(id)
  })
  ;['profile-line-src', 'profile-start-src', 'profile-end-src'].forEach(id => {
    if (map.getSource(id)) map.removeSource(id)
  })

  if (!profileLine?.start) return

  map.addSource('profile-start-src', {
    type: 'geojson',
    data: { type: 'Feature', geometry: { type: 'Point', coordinates: profileLine.start } },
  })
  map.addLayer({
    id:     'profile-start',
    type:   'circle',
    source: 'profile-start-src',
    paint:  { 'circle-radius': 6, 'circle-color': '#22d3ee', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
  })

  if (!profileLine.end) return

  map.addSource('profile-line-src', {
    type: 'geojson',
    data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [profileLine.start, profileLine.end] } },
  })
  map.addLayer({
    id:     'profile-line',
    type:   'line',
    source: 'profile-line-src',
    paint:  { 'line-color': '#22d3ee', 'line-width': 2, 'line-dasharray': [4, 2] },
  })

  map.addSource('profile-end-src', {
    type: 'geojson',
    data: { type: 'Feature', geometry: { type: 'Point', coordinates: profileLine.end } },
  })
  map.addLayer({
    id:     'profile-end',
    type:   'circle',
    source: 'profile-end-src',
    paint:  { 'circle-radius': 6, 'circle-color': '#4ade80', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
  })
}

function applyLrmOverlay(map, enabled, radius, opacity) {
  if (map.getLayer('lrm-layer'))   map.removeLayer('lrm-layer')
  if (map.getSource('lrm-source')) map.removeSource('lrm-source')
  if (!enabled) return
  const beforeLayer = map.getLayer('nls-layer-0') ? 'nls-layer-0' : undefined
  map.addSource('lrm-source', {
    type:    'raster',
    tiles:   [`lrm://${radius}/{z}/{x}/{y}`],
    tileSize: 256,
    minzoom:  10,
    maxzoom:  15,
  })
  map.addLayer({
    id:     'lrm-layer',
    type:   'raster',
    source: 'lrm-source',
    paint:  { 'raster-opacity': opacity },
  }, beforeLayer)
}

// SVF overlay — multi-scale openness proxy
function applySvfOverlay(map, enabled, strength, opacity) {
  if (map.getLayer('svf-layer'))   map.removeLayer('svf-layer')
  if (map.getSource('svf-source')) map.removeSource('svf-source')
  if (!enabled) return
  const beforeLayer = map.getLayer('nls-layer-0') ? 'nls-layer-0' : undefined
  map.addSource('svf-source', {
    type:    'raster',
    tiles:   [`svf://${strength}/{z}/{x}/{y}`],
    tileSize: 256,
    minzoom:  11,
    maxzoom:  15,
  })
  map.addLayer({
    id:     'svf-layer',
    type:   'raster',
    source: 'svf-source',
    paint:  { 'raster-opacity': opacity },
  }, beforeLayer)
}

function applySlopeOverlay(map, enabled, opacity, azimuth) {
  if (map.getLayer('slope-layer')) map.removeLayer('slope-layer')
  if (!enabled) return
  if (!map.getSource('terrain-rgb')) {
    map.addSource('terrain-rgb', {
      type:     'raster-dem',
      tiles:    [TERRAIN_TILES],
      tileSize: 256,
      encoding: 'terrarium',
    })
  }
  const beforeLayer = map.getLayer('nls-layer-0') ? 'nls-layer-0' : undefined
  map.addLayer({
    id:     'slope-layer',
    type:   'hillshade',
    source: 'terrain-rgb',
    paint: {
      'hillshade-illumination-direction': (azimuth + 90) % 360,
      'hillshade-illumination-anchor':    'map',
      'hillshade-exaggeration':           1.0,
      'hillshade-shadow-color':    `rgba(255, 100, 30, ${opacity})`,
      'hillshade-highlight-color': 'rgba(255, 255, 255, 0)',
      'hillshade-accent-color':    `rgba(220, 80, 20, ${Math.min(1, opacity * 0.8)})`,
    },
  }, beforeLayer)
}

// Multi-azimuth hillshade blend — three stacked hillshade layers from
// different sun directions. Highlights features regardless of orientation.
function applyMultiHillshade(map, enabled, opacity) {
  ;['mh-1', 'mh-2', 'mh-3'].forEach(id => {
    if (map.getLayer(id)) map.removeLayer(id)
  })
  if (!enabled) return
  if (!map.getSource('terrain-rgb')) {
    map.addSource('terrain-rgb', {
      type: 'raster-dem', tiles: [TERRAIN_TILES],
      tileSize: 256, encoding: 'terrarium',
    })
  }
  const beforeLayer =
    map.getLayer('lrm-layer')   ? 'lrm-layer'   :
    map.getLayer('svf-layer')   ? 'svf-layer'   :
    map.getLayer('nls-layer-0') ? 'nls-layer-0' : undefined

  const dirs = [315, 225, 45]   // NW, SW, NE — covers main scarp orientations
  const perLayerOpacity = opacity / 3
  dirs.forEach((dir, i) => {
    map.addLayer({
      id:     `mh-${i + 1}`,
      type:   'hillshade',
      source: 'terrain-rgb',
      paint: {
        'hillshade-illumination-direction': dir,
        'hillshade-illumination-anchor':    'map',
        'hillshade-exaggeration':           1.0,
        'hillshade-shadow-color':    `rgba(20, 20, 30, ${Math.min(1, perLayerOpacity * 1.6)})`,
        'hillshade-highlight-color': `rgba(255, 255, 240, ${Math.min(1, perLayerOpacity * 1.6)})`,
        'hillshade-accent-color':    `rgba(50, 50, 60, ${perLayerOpacity})`,
      },
    }, beforeLayer)
  })
}

// Find marker overlay (points + polygons, plus the in-progress polygon).
function applyFinds(map, finds, drawingPolygon) {
  ;['finds-point', 'finds-fill', 'finds-line', 'draft-line', 'draft-points'].forEach(id => {
    if (map.getLayer(id)) map.removeLayer(id)
  })
  ;['finds-source', 'draft-source'].forEach(id => {
    if (map.getSource(id)) map.removeSource(id)
  })

  // Committed finds
  map.addSource('finds-source', {
    type: 'geojson',
    data: findsToGeoJSON(finds),
  })
  map.addLayer({
    id: 'finds-fill', type: 'fill', source: 'finds-source',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.18 },
  })
  map.addLayer({
    id: 'finds-line', type: 'line', source: 'finds-source',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': ['get', 'color'], 'line-width': 2 },
  })
  map.addLayer({
    id: 'finds-point', type: 'circle', source: 'finds-source',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 7,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    },
  })

  // In-progress polygon
  if (drawingPolygon && drawingPolygon.length > 0) {
    map.addSource('draft-source', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [
          ...(drawingPolygon.length >= 2 ? [{
            type: 'Feature', geometry: {
              type: 'LineString', coordinates: drawingPolygon,
            }, properties: {},
          }] : []),
          ...drawingPolygon.map((c) => ({
            type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: {},
          })),
        ],
      },
    })
    map.addLayer({
      id: 'draft-line', type: 'line', source: 'draft-source',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#f43f5e', 'line-width': 2, 'line-dasharray': [3, 2] },
    })
    map.addLayer({
      id: 'draft-points', type: 'circle', source: 'draft-source',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 5,
        'circle-color': '#f43f5e',
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
      },
    })
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function MapContainer({
  lidarLayer,
  lidarDataset,
  hillshadeExaggeration,
  terrain3D,
  lidarOpacity,
  searchTarget,
  onViewportChange,
  onCursorMove,
  osOverlayEnabled,
  osSeriesId,
  osOverlayOpacity,
  sunAzimuth,
  slopeOverlay,
  slopeOpacity,
  lrmEnabled,
  lrmRadius,
  lrmOpacity,
  svfEnabled,
  svfStrength,
  svfOpacity,
  multiHillshade,
  multiHillshadeOpacity,
  contoursEnabled,
  contourInterval,
  basemap,
  flyToTarget,
  elevationProfileMode,
  profileLine,
  onProfileClick,
  finds,
  drawMode,
  drawingPolygon,
  onDrawClick,
  onDrawDouble,
}) {
  const wrapperRef  = useRef(null)
  const leftDivRef  = useRef(null)
  const rightDivRef = useRef(null)
  const sliderRef   = useRef(null)
  const dividerRef  = useRef(null)
  const leftMapRef  = useRef(null)
  const rightMapRef = useRef(null)
  const syncingRef  = useRef(false)
  const sliderPctRef = useRef(50)

  const osOverlayEnabledRef = useRef(osOverlayEnabled)
  const osSeriesIdRef       = useRef(osSeriesId)
  const osOverlayOpacityRef = useRef(osOverlayOpacity)
  const slopeOverlayRef     = useRef(slopeOverlay)
  const slopeOpacityRef     = useRef(slopeOpacity)
  const sunAzimuthRef       = useRef(sunAzimuth)
  const lrmEnabledRef       = useRef(lrmEnabled)
  const lrmRadiusRef        = useRef(lrmRadius)
  const lrmOpacityRef       = useRef(lrmOpacity)
  const svfEnabledRef       = useRef(svfEnabled)
  const svfStrengthRef      = useRef(svfStrength)
  const svfOpacityRef       = useRef(svfOpacity)
  const mhEnabledRef        = useRef(multiHillshade)
  const mhOpacityRef        = useRef(multiHillshadeOpacity)
  const contoursEnabledRef  = useRef(contoursEnabled)
  const contourIntervalRef  = useRef(contourInterval)
  const findsRef            = useRef(finds)
  const drawingPolygonRef   = useRef(drawingPolygon)
  osOverlayEnabledRef.current = osOverlayEnabled
  osSeriesIdRef.current       = osSeriesId
  osOverlayOpacityRef.current = osOverlayOpacity
  slopeOverlayRef.current     = slopeOverlay
  slopeOpacityRef.current     = slopeOpacity
  sunAzimuthRef.current       = sunAzimuth
  lrmEnabledRef.current       = lrmEnabled
  lrmRadiusRef.current        = lrmRadius
  lrmOpacityRef.current       = lrmOpacity
  svfEnabledRef.current       = svfEnabled
  svfStrengthRef.current      = svfStrength
  svfOpacityRef.current       = svfOpacity
  mhEnabledRef.current        = multiHillshade
  mhOpacityRef.current        = multiHillshadeOpacity
  contoursEnabledRef.current  = contoursEnabled
  contourIntervalRef.current  = contourInterval
  findsRef.current            = finds
  drawingPolygonRef.current   = drawingPolygon

  const profileLineRef         = useRef(profileLine)
  const elevationProfileModeRef = useRef(elevationProfileMode)
  const onProfileClickRef      = useRef(onProfileClick)
  const drawModeRef            = useRef(drawMode)
  const onDrawClickRef         = useRef(onDrawClick)
  const onDrawDoubleRef        = useRef(onDrawDouble)
  profileLineRef.current        = profileLine
  elevationProfileModeRef.current = elevationProfileMode
  onProfileClickRef.current     = onProfileClick
  drawModeRef.current           = drawMode
  onDrawClickRef.current        = onDrawClick
  onDrawDoubleRef.current       = onDrawDouble

  const [viewMode,      setViewMode]      = useState('swipe')
  const [linkedCursor,  setLinkedCursor]  = useState(null)
  const [coordReadout,  setCoordReadout]  = useState(null)

  // ── Slider drag ────────────────────────────────────────────────────────

  const updateSlider = useCallback((pct) => {
    const c = Math.max(2, Math.min(98, pct))
    sliderPctRef.current = c
    if (sliderRef.current)  sliderRef.current.style.left  = `${c}%`
    if (dividerRef.current) dividerRef.current.style.left = `${c}%`
    if (rightDivRef.current)
      rightDivRef.current.style.clipPath = `inset(0 0 0 ${c}%)`
    leftMapRef.current?.resize()
    rightMapRef.current?.resize()
  }, [])

  const onDragStart = useCallback((startX) => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const move = (e) => {
      const x    = e.touches ? e.touches[0].clientX : e.clientX
      const rect = wrapper.getBoundingClientRect()
      updateSlider(((x - rect.left) / rect.width) * 100)
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup',   up)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend',  up)
      document.body.style.cursor     = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor     = 'ew-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup',   up)
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend',  up)
  }, [updateSlider])

  // ── Linked cursor handlers ─────────────────────────────────────────────

  const handleMouseMove  = useCallback((e) => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const rect = wrapper.getBoundingClientRect()
    setLinkedCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  }, [])

  const handleMouseLeave = useCallback(() => {
    setLinkedCursor(null)
    setCoordReadout(null)
    onCursorMove?.(null)
  }, [onCursorMove])

  // ── Mount: create both maps ─────────────────────────────────────────────

  useEffect(() => {
    const leftMap = new maplibregl.Map({
      container: leftDivRef.current,
      style:     buildBasemapStyle(basemap),
      center:    INITIAL_CENTER,
      zoom:      INITIAL_ZOOM,
      pitch:     INITIAL_PITCH,
      bearing:   INITIAL_BEARING,
      attributionControl: false,
    })

    const rightMap = new maplibregl.Map({
      container: rightDivRef.current,
      style:     buildLidarStyle(lidarLayer, lidarDataset, lidarOpacity),
      center:    INITIAL_CENTER,
      zoom:      INITIAL_ZOOM,
      pitch:     INITIAL_PITCH,
      bearing:   INITIAL_BEARING,
      attributionControl: false,
    })

    leftMapRef.current  = leftMap
    rightMapRef.current = rightMap

    const syncTo = (src, tgt) => {
      if (syncingRef.current) return
      syncingRef.current = true
      tgt.jumpTo({
        center:  src.getCenter(),
        zoom:    src.getZoom(),
        bearing: src.getBearing(),
        pitch:   src.getPitch(),
      })
      syncingRef.current = false
    }
    leftMap.on('move',  () => syncTo(leftMap,  rightMap))
    rightMap.on('move', () => syncTo(rightMap, leftMap))

    const emitViewport = () => {
      const c = leftMap.getCenter()
      onViewportChange?.({
        lat:     c.lat,
        lng:     c.lng,
        zoom:    leftMap.getZoom(),
        bearing: leftMap.getBearing(),
        pitch:   leftMap.getPitch(),
      })
    }
    leftMap.on('moveend', emitViewport)

    // Cursor coordinate readout from either map
    const onMoveCursor = (e) => {
      const { lng, lat } = e.lngLat
      const readout = { lng, lat }
      setCoordReadout(readout)
      onCursorMove?.(readout)
    }
    leftMap.on('mousemove',  onMoveCursor)
    rightMap.on('mousemove', onMoveCursor)

    leftMap.addControl(new maplibregl.NavigationControl(),  'bottom-left')
    rightMap.addControl(new maplibregl.NavigationControl(), 'bottom-right')
    leftMap.addControl(
      new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }),
      'bottom-left'
    )
    rightMap.addControl(
      new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }),
      'bottom-right'
    )

    // Apply finds layer once style is loaded
    rightMap.once('style.load', () => {
      applyFinds(rightMap, findsRef.current, drawingPolygonRef.current)
    })
    leftMap.once('style.load', () => {
      applyFinds(leftMap, findsRef.current, drawingPolygonRef.current)
    })

    updateSlider(50)
    emitViewport()

    return () => { leftMap.remove(); rightMap.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Basemap swap → rebuild left map style ──────────────────────────────

  useEffect(() => {
    const map = leftMapRef.current
    if (!map) return
    map.setStyle(buildBasemapStyle(basemap))
    map.once('style.load', () => {
      // re-apply overlays that live on the left map
      applyNlsOverlay(map, osOverlayEnabledRef.current, osSeriesIdRef.current, osOverlayOpacityRef.current)
      applyProfileLine(map, profileLineRef.current)
      applyFinds(map, findsRef.current, drawingPolygonRef.current)
    })
  }, [basemap])

  // ── lidarLayer / lidarDataset → swap WMS source ─────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return

    const apply = () => {
      const cfg = resolveConfig(lidarLayer, lidarDataset)

      if (map.getLayer('lidar-layer')) map.removeLayer('lidar-layer')
      if (map.getSource('lidar-wms'))  map.removeSource('lidar-wms')

      map.addSource('lidar-wms', {
        type:        'raster',
        tiles:       [buildWmsTileUrl(cfg.endpoint, cfg.hillshadeLayer)],
        tileSize:    256,
        attribution: '© Environment Agency',
      })
      map.addLayer({
        id:     'lidar-layer',
        type:   'raster',
        source: 'lidar-wms',
        paint:  { 'raster-opacity': lidarOpacity },
      })
      // Re-apply overlays in z-order
      applySlopeOverlay(map, slopeOverlayRef.current, slopeOpacityRef.current, sunAzimuthRef.current)
      applyMultiHillshade(map, mhEnabledRef.current, mhOpacityRef.current)
      applySvfOverlay(map, svfEnabledRef.current, svfStrengthRef.current, svfOpacityRef.current)
      applyLrmOverlay(map, lrmEnabledRef.current, lrmRadiusRef.current, lrmOpacityRef.current)
      applyNlsOverlay(map, osOverlayEnabledRef.current, osSeriesIdRef.current, osOverlayOpacityRef.current)
      applyProfileLine(map, profileLineRef.current)
      applyFinds(map, findsRef.current, drawingPolygonRef.current)
    }

    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lidarLayer, lidarDataset])

  // ── lidarOpacity → paint property only ─────────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const apply = () => {
      if (map.getLayer('lidar-layer'))
        map.setPaintProperty('lidar-layer', 'raster-opacity', lidarOpacity)
    }
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  }, [lidarOpacity])

  // ── hillshadeExaggeration → CSS filter on right map canvas ─────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const brightness = Math.max(0.1, 0.4 + hillshadeExaggeration * 0.6)
    const contrast   = Math.max(0.1, 0.6 + hillshadeExaggeration * 0.5)
    map.getCanvas().style.filter =
      `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)})`
  }, [hillshadeExaggeration])

  // ── sunAzimuth → rotate map bearing + slope direction ──────────────────

  useEffect(() => {
    const left = leftMapRef.current
    if (!left) return
    const bearing = (315 - sunAzimuth + 360) % 360
    left.jumpTo({ bearing })

    const right = rightMapRef.current
    if (right?.isStyleLoaded() && right.getLayer('slope-layer')) {
      right.setPaintProperty(
        'slope-layer',
        'hillshade-illumination-direction',
        (sunAzimuth + 90) % 360,
      )
    }
  }, [sunAzimuth])

  // ── slopeOverlay toggle ────────────────────────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const apply = () => applySlopeOverlay(map, slopeOverlay, slopeOpacity, sunAzimuthRef.current)
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slopeOverlay])

  useEffect(() => {
    const map = rightMapRef.current
    if (!map?.isStyleLoaded() || !map.getLayer('slope-layer')) return
    map.setPaintProperty('slope-layer', 'hillshade-shadow-color',
      `rgba(255, 100, 30, ${slopeOpacity})`)
    map.setPaintProperty('slope-layer', 'hillshade-accent-color',
      `rgba(220, 80, 20, ${Math.min(1, slopeOpacity * 0.8)})`)
  }, [slopeOpacity])

  // ── lrm enable / radius → rebuild ──────────────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const apply = () => applyLrmOverlay(map, lrmEnabled, lrmRadius, lrmOpacity)
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lrmEnabled, lrmRadius])

  useEffect(() => {
    const map = rightMapRef.current
    if (!map?.isStyleLoaded() || !map.getLayer('lrm-layer')) return
    map.setPaintProperty('lrm-layer', 'raster-opacity', lrmOpacity)
  }, [lrmOpacity])

  // ── SVF / openness ─────────────────────────────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const apply = () => applySvfOverlay(map, svfEnabled, svfStrength, svfOpacity)
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svfEnabled, svfStrength])

  useEffect(() => {
    const map = rightMapRef.current
    if (!map?.isStyleLoaded() || !map.getLayer('svf-layer')) return
    map.setPaintProperty('svf-layer', 'raster-opacity', svfOpacity)
  }, [svfOpacity])

  // ── Multi-azimuth hillshade ───────────────────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return
    const apply = () => applyMultiHillshade(map, multiHillshade, multiHillshadeOpacity)
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiHillshade, multiHillshadeOpacity])

  // ── Contours: refresh GeoJSON on moveend ───────────────────────────────

  useEffect(() => {
    const map = rightMapRef.current
    if (!map) return

    const refresh = async () => {
      if (map.getLayer('contour-major')) map.removeLayer('contour-major')
      if (map.getLayer('contour-minor')) map.removeLayer('contour-minor')
      if (map.getSource('contour-source')) map.removeSource('contour-source')
      if (!contoursEnabledRef.current) return
      const fc = await fetchContoursForBounds(map.getBounds(), map.getZoom(), contourIntervalRef.current)
      if (!fc) return
      const beforeLayer =
        map.getLayer('lrm-layer')   ? 'lrm-layer'   :
        map.getLayer('svf-layer')   ? 'svf-layer'   :
        map.getLayer('nls-layer-0') ? 'nls-layer-0' : undefined

      map.addSource('contour-source', { type: 'geojson', data: fc })
      map.addLayer({
        id: 'contour-minor', type: 'line', source: 'contour-source',
        filter: ['!=', ['get', 'major'], 1],
        paint: {
          'line-color': 'rgba(180, 110, 30, 0.55)',
          'line-width': 0.6,
        },
      }, beforeLayer)
      map.addLayer({
        id: 'contour-major', type: 'line', source: 'contour-source',
        filter: ['==', ['get', 'major'], 1],
        paint: {
          'line-color': 'rgba(220, 140, 50, 0.85)',
          'line-width': 1.2,
        },
      }, beforeLayer)
    }

    const debounced = (() => {
      let t = null
      return () => { clearTimeout(t); t = setTimeout(refresh, 250) }
    })()

    if (map.isStyleLoaded()) refresh()
    else map.once('style.load', refresh)
    map.on('moveend', debounced)
    return () => { map.off('moveend', debounced) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contoursEnabled, contourInterval])

  // ── terrain3D toggle ───────────────────────────────────────────────────

  useEffect(() => {
    const leftMap  = leftMapRef.current
    const rightMap = rightMapRef.current
    if (!leftMap || !rightMap) return

    const apply = (map, enable) => {
      if (!map.isStyleLoaded()) {
        map.once('style.load', () => apply(map, enable))
        return
      }
      if (enable) {
        if (!map.getSource('terrain-rgb')) {
          map.addSource('terrain-rgb', {
            type: 'raster-dem', tiles: [TERRAIN_TILES],
            tileSize: 256, encoding: 'terrarium',
          })
        }
        map.setTerrain({ source: 'terrain-rgb', exaggeration: 1.5 })
        map.easeTo({ pitch: 55, duration: 800 })
      } else {
        map.setTerrain(null)
        map.easeTo({ pitch: 0, duration: 800 })
      }
    }

    apply(leftMap,  terrain3D)
    apply(rightMap, terrain3D)
  }, [terrain3D])

  // ── searchTarget → fly both maps ───────────────────────────────────────

  useEffect(() => {
    if (!searchTarget) return
    leftMapRef.current?.flyTo({
      center:    [searchTarget.lng, searchTarget.lat],
      zoom:      14,
      duration:  1800,
      essential: true,
    })
  }, [searchTarget])

  useEffect(() => {
    if (!flyToTarget) return
    leftMapRef.current?.flyTo(flyToTarget)
  }, [flyToTarget])

  // ── NLS overlay ───────────────────────────────────────────────────────

  useEffect(() => {
    const maps = [leftMapRef.current, rightMapRef.current].filter(Boolean)
    maps.forEach(map => {
      const apply = () => applyNlsOverlay(map, osOverlayEnabled, osSeriesId, osOverlayOpacity)
      if (map.isStyleLoaded()) apply()
      else map.once('style.load', apply)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [osOverlayEnabled, osSeriesId])

  useEffect(() => {
    const maps = [leftMapRef.current, rightMapRef.current].filter(Boolean)
    maps.forEach(map => {
      for (let i = 0; i < MAX_NLS_SOURCES; i++) {
        if (map.getLayer(`nls-layer-${i}`))
          map.setPaintProperty(`nls-layer-${i}`, 'raster-opacity', osOverlayOpacity)
      }
    })
  }, [osOverlayOpacity])

  // ── Elevation profile click handler ───────────────────────────────────

  useEffect(() => {
    const leftMap  = leftMapRef.current
    const rightMap = rightMapRef.current
    if (!leftMap || !rightMap) return
    if (!elevationProfileMode) return

    const handler = (e) => onProfileClickRef.current?.([e.lngLat.lng, e.lngLat.lat])
    leftMap.on('click',  handler)
    rightMap.on('click', handler)
    return () => {
      leftMap.off('click',  handler)
      rightMap.off('click', handler)
    }
  }, [elevationProfileMode])

  // ── Find drawing click handlers ───────────────────────────────────────

  useEffect(() => {
    const leftMap  = leftMapRef.current
    const rightMap = rightMapRef.current
    if (!leftMap || !rightMap) return
    if (!drawMode) return

    const click = (e) => onDrawClickRef.current?.([e.lngLat.lng, e.lngLat.lat])
    const dbl   = (e) => {
      e.preventDefault?.()
      onDrawDoubleRef.current?.()
    }
    leftMap.on('click',     click)
    rightMap.on('click',    click)
    leftMap.on('dblclick',  dbl)
    rightMap.on('dblclick', dbl)
    leftMap.doubleClickZoom.disable()
    rightMap.doubleClickZoom.disable()
    return () => {
      leftMap.off('click',    click)
      rightMap.off('click',   click)
      leftMap.off('dblclick', dbl)
      rightMap.off('dblclick', dbl)
      leftMap.doubleClickZoom.enable()
      rightMap.doubleClickZoom.enable()
    }
  }, [drawMode])

  // ── Cursor: crosshair when in profile or draw mode ────────────────────

  useEffect(() => {
    const leftMap  = leftMapRef.current
    const rightMap = rightMapRef.current
    if (!leftMap || !rightMap) return
    const cursor = (elevationProfileMode || drawMode) ? 'crosshair' : ''
    leftMap.getCanvas().style.cursor  = cursor
    rightMap.getCanvas().style.cursor = cursor
  }, [elevationProfileMode, drawMode])

  // ── Profile line + finds re-apply ─────────────────────────────────────

  useEffect(() => {
    const maps = [leftMapRef.current, rightMapRef.current].filter(Boolean)
    if (!maps.length) return
    maps.forEach(map => {
      const apply = () => applyProfileLine(map, profileLine)
      if (map.isStyleLoaded()) apply()
      else map.once('style.load', apply)
    })
  }, [profileLine])

  useEffect(() => {
    const maps = [leftMapRef.current, rightMapRef.current].filter(Boolean)
    maps.forEach(map => {
      const apply = () => applyFinds(map, finds, drawingPolygon)
      if (map.isStyleLoaded()) apply()
      else map.once('style.load', apply)
    })
  }, [finds, drawingPolygon])

  // ── viewMode → reposition divs ────────────────────────────────────────

  useEffect(() => {
    const leftDiv  = leftDivRef.current
    const rightDiv = rightDivRef.current
    if (!leftDiv || !rightDiv) return

    if (viewMode === 'sidebyside') {
      leftDiv.style.right    = '50%'
      rightDiv.style.left    = '50%'
      rightDiv.style.clipPath = 'none'
      if (sliderRef.current)  sliderRef.current.style.visibility  = 'hidden'
      if (dividerRef.current) dividerRef.current.style.left = '50%'
    } else {
      leftDiv.style.right    = '0'
      rightDiv.style.left    = '0'
      rightDiv.style.clipPath = `inset(0 0 0 ${sliderPctRef.current}%)`
      if (sliderRef.current)  sliderRef.current.style.visibility  = ''
      if (sliderRef.current)  sliderRef.current.style.left = `${sliderPctRef.current}%`
      if (dividerRef.current) dividerRef.current.style.left = `${sliderPctRef.current}%`
    }

    requestAnimationFrame(() => {
      leftMapRef.current?.resize()
      rightMapRef.current?.resize()
    })
  }, [viewMode])

  // ── Render ─────────────────────────────────────────────────────────────

  const wrapperW = wrapperRef.current?.offsetWidth ?? 800
  const halfW    = wrapperW / 2

  let secondaryCursor = null
  let onLeftSide      = false
  if (linkedCursor) {
    if (viewMode === 'sidebyside') {
      onLeftSide = linkedCursor.x < halfW
      secondaryCursor = {
        x: onLeftSide ? halfW + linkedCursor.x : linkedCursor.x - halfW,
        y: linkedCursor.y,
      }
    } else {
      const sliderX = wrapperW * sliderPctRef.current / 100
      onLeftSide      = linkedCursor.x < sliderX
      secondaryCursor = { x: linkedCursor.x, y: linkedCursor.y }
    }
  }

  const basemapLabel = basemapById(basemap).label

  return (
    <div
      ref={wrapperRef}
      className="relative w-full h-full overflow-hidden select-none"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div ref={leftDivRef} className="absolute inset-0" />
      <div
        ref={rightDivRef}
        className="absolute inset-0"
        style={{ clipPath: 'inset(0 0 0 50%)' }}
      />

      <div
        ref={dividerRef}
        className="absolute top-0 bottom-0 w-0.5 bg-white/80 shadow-[0_0_10px_rgba(255,255,255,0.6)] pointer-events-none z-10"
        style={{ left: '50%' }}
      />

      <div
        ref={sliderRef}
        className="absolute top-1/2 z-20 -translate-y-1/2 -translate-x-1/2 cursor-ew-resize"
        style={{ left: '50%' }}
        onMouseDown={e => { e.preventDefault(); onDragStart(e.clientX) }}
        onTouchStart={e => onDragStart(e.touches[0].clientX)}
      >
        <div className="w-11 h-11 rounded-full bg-gray-900/80 border-2 border-white/90
                        shadow-[0_0_0_4px_rgba(255,255,255,0.15),0_4px_24px_rgba(0,0,0,0.7)]
                        flex items-center justify-center backdrop-blur-sm
                        hover:bg-gray-800/90 transition-colors">
          <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5}
              d="M8 7l-4 5 4 5M16 7l4 5-4 5" />
          </svg>
        </div>
      </div>

      {secondaryCursor && (
        <div
          className="absolute inset-0 pointer-events-none z-30"
          style={viewMode === 'swipe' ? {
            clipPath: onLeftSide
              ? `inset(0 0 0 ${sliderPctRef.current.toFixed(1)}%)`
              : `inset(0 ${(100 - sliderPctRef.current).toFixed(1)}% 0 0)`,
          } : {}}
        >
          <div
            className="absolute"
            style={{ left: secondaryCursor.x, top: secondaryCursor.y }}
          >
            <svg
              width="22" height="22" viewBox="0 0 22 22" fill="none"
              style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.8))' }}
            >
              <path
                d="M2 2 L2 17 L6 12.5 L9.5 20 L12 18.8 L8.5 11.2 L15 11.2 Z"
                fill="white"
                stroke="rgba(0,0,0,0.55)"
                strokeWidth="1"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      )}

      {/* View mode toggle */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 flex rounded-lg overflow-hidden
                      bg-gray-900/85 border border-white/15 backdrop-blur-sm shadow-lg">
        <button
          onClick={() => setViewMode('swipe')}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'swipe' ? 'bg-white/20 text-white' : 'text-white/45 hover:text-white/75'
          }`}
        >Swipe</button>
        <div className="w-px bg-white/15 my-1" />
        <button
          onClick={() => setViewMode('sidebyside')}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'sidebyside' ? 'bg-white/20 text-white' : 'text-white/45 hover:text-white/75'
          }`}
        >Side by Side</button>
      </div>

      {/* Map labels */}
      <div className="absolute bottom-16 left-4 z-10 pointer-events-none">
        <span className="text-xs bg-black/60 text-blue-200 px-2.5 py-1 rounded-lg font-medium tracking-wide backdrop-blur-sm">
          {basemapLabel}
        </span>
      </div>
      <div className="absolute bottom-16 right-4 z-10 pointer-events-none">
        <span className="text-xs bg-black/60 text-green-200 px-2.5 py-1 rounded-lg font-medium tracking-wide backdrop-blur-sm">
          LiDAR (EA)
        </span>
      </div>

      {/* Coordinate readout */}
      {coordReadout && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="text-xs font-mono bg-gray-900/80 text-gray-200 border border-white/10
                          px-2.5 py-1 rounded backdrop-blur-sm">
            {coordReadout.lat.toFixed(5)}°N, {coordReadout.lng.toFixed(5)}°E
          </div>
        </div>
      )}
    </div>
  )
}
