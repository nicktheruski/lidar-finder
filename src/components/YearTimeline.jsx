import { useState, useEffect, useCallback, useRef } from 'react'

// ---------------------------------------------------------------------------
// Available LiDAR datasets — verified against EA WMS GetCapabilities
// ---------------------------------------------------------------------------

export const DATASETS = [
  {
    id:       'composite',
    label:    'Latest',
    badge:    'Best quality',
    years:    '1998–present',
    desc:     'Composite of all available surveys. Updated periodically with newest data.',
    color:    'blue',
    dtm: {
      endpoint: 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wms',
      hillshadeLayer: 'Lidar_Composite_Hillshade_DTM_1m',
      elevationLayer: 'Lidar_Composite_Elevation_DTM_1m',
    },
    dsm: {
      endpoint: 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-first-return-dsm-1m/wms',
      hillshadeLayer: 'Lidar_Composite_Hillshade_FZ_DSM_1m',
      elevationLayer: 'Lidar_Composite_FZ_DSM_1m',
    },
  },
  {
    id:    '2022',
    label: '2022',
    badge: 'Archive',
    years: '2022',
    desc:  'Fixed snapshot of all surveyed areas as of 2022. Use to detect landscape change.',
    color: 'amber',
    dtm: {
      endpoint:       'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m-2022/wms',
      hillshadeLayer: 'Lidar_Composite_Hillshade_DTM_1m',
      elevationLayer: 'Lidar_Composite_Elevation_DTM_1m',
    },
    // No confirmed year-specific DSM for 2022 — falls back to composite DSM
    dsm: null,
  },
]

// ---------------------------------------------------------------------------
// Coverage check helpers
// ---------------------------------------------------------------------------

/** Convert WGS84 lat/lng → EPSG:3857 (Web Mercator) */
function toMercator(lat, lng) {
  const x = lng * 20037508.34 / 180
  const y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (Math.PI / 180) * 20037508.34 / 180
  return { x, y }
}

/**
 * Check if a WMS endpoint has data at a given location.
 * Uses GetFeatureInfo with a 10×10 pixel box centred on the point.
 * Returns { hasCoverage: bool, elevation?: number }
 */
async function checkCoverage(endpoint, elevationLayer, lat, lng, signal) {
  const { x, y } = toMercator(lat, lng)
  const d = 800 // 800 m box
  const params = new URLSearchParams({
    SERVICE:      'WMS',
    VERSION:      '1.3.0',
    REQUEST:      'GetFeatureInfo',
    LAYERS:       elevationLayer,
    QUERY_LAYERS: elevationLayer,
    INFO_FORMAT:  'application/json',
    CRS:          'EPSG:3857',
    WIDTH:        '10',
    HEIGHT:       '10',
    BBOX:         `${x - d},${y - d},${x + d},${y + d}`,
    I:            '5',
    J:            '5',
  })
  const r = await fetch(`${endpoint}?${params}`, { signal })
  const data = await r.json()
  const elev = data.features?.[0]?.properties?.Elevation
  return { hasCoverage: elev != null, elevation: elev ?? null }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * YearTimeline — horizontal bottom bar for switching LiDAR datasets.
 *
 * Shows the two confirmed EA WMS streaming snapshots with:
 *  - Coverage indicator (checked live at the current viewport centre)
 *  - Elevation readout at that point (from GetFeatureInfo)
 *  - Clear labels about what each dataset represents
 */
export default function YearTimeline({
  lidarLayer,
  lidarDataset,
  setLidarDataset,
  viewportCenter,  // { lat, lng } — updated on map moveend
}) {
  const [coverage,  setCoverage]  = useState({}) // { [datasetId]: { hasCoverage, elevation } | 'checking' | 'error' }
  const [expanded,  setExpanded]  = useState(false)
  const abortRef = useRef(null)

  // Run coverage checks whenever viewport changes
  useEffect(() => {
    if (!viewportCenter) return

    // Cancel any in-flight checks
    abortRef.current?.abort()
    abortRef.current = new AbortController()
    const signal = abortRef.current.signal

    // Mark all as checking
    setCoverage(Object.fromEntries(DATASETS.map(d => [d.id, 'checking'])))

    // Check each dataset in parallel
    DATASETS.forEach(async (ds) => {
      // Pick the surface-specific config, falling back to composite DTM
      const cfg = (lidarLayer === 'dsm' && ds.dsm) ? ds.dsm : ds.dtm
      try {
        const result = await checkCoverage(cfg.endpoint, cfg.elevationLayer, viewportCenter.lat, viewportCenter.lng, signal)
        if (!signal.aborted) setCoverage(prev => ({ ...prev, [ds.id]: result }))
      } catch {
        if (!signal.aborted) setCoverage(prev => ({ ...prev, [ds.id]: 'error' }))
      }
    })

    return () => abortRef.current?.abort()
  }, [viewportCenter, lidarLayer])

  const selectedDs = DATASETS.find(d => d.id === lidarDataset) ?? DATASETS[0]

  // Coverage badge for a dataset
  const CoverageBadge = ({ id }) => {
    const c = coverage[id]
    if (!c || c === 'checking')
      return <span className="inline-flex items-center gap-1 text-gray-500 text-xs"><span className="w-1.5 h-1.5 rounded-full bg-gray-600 animate-pulse" />checking</span>
    if (c === 'error')
      return <span className="text-gray-600 text-xs">unknown</span>
    if (!c.hasCoverage)
      return <span className="inline-flex items-center gap-1 text-red-400 text-xs"><span className="w-1.5 h-1.5 rounded-full bg-red-500" />no data here</span>
    return (
      <span className="inline-flex items-center gap-1 text-green-400 text-xs">
        <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
        {c.elevation != null ? `${c.elevation.toFixed(1)} m` : 'covered'}
      </span>
    )
  }

  return (
    <div className="absolute bottom-0 left-0 right-0 z-20">
      {/* Expanded panel */}
      {expanded && (
        <div className="mx-3 mb-1 bg-gray-900/97 border border-gray-700 rounded-xl shadow-2xl backdrop-blur-sm overflow-hidden">
          <div className="px-4 pt-3 pb-1 flex items-center justify-between border-b border-gray-800">
            <span className="text-xs font-semibold text-gray-300 uppercase tracking-wider">Survey Data</span>
            <span className="text-xs text-gray-500">Coverage at viewport centre</span>
          </div>
          <div className="divide-y divide-gray-800">
            {DATASETS.map(ds => {
              const isSelected = lidarDataset === ds.id
              const c = coverage[ds.id]
              const hasCoverage = c && c !== 'checking' && c !== 'error' && c.hasCoverage

              return (
                <button
                  key={ds.id}
                  onClick={() => { setLidarDataset(ds.id); setExpanded(false) }}
                  disabled={c !== 'checking' && c !== undefined && !hasCoverage}
                  className={`
                    w-full text-left px-4 py-3 flex items-center gap-3 transition-colors
                    ${isSelected ? 'bg-gray-800/60' : 'hover:bg-gray-800/30'}
                    ${c !== 'checking' && c !== undefined && !hasCoverage ? 'opacity-40 cursor-not-allowed' : ''}
                  `}
                >
                  {/* Selection indicator */}
                  <div className={`w-3 h-3 rounded-full border-2 shrink-0 ${
                    isSelected
                      ? ds.color === 'blue' ? 'bg-blue-500 border-blue-400' : 'bg-amber-500 border-amber-400'
                      : 'bg-transparent border-gray-600'
                  }`} />

                  {/* Dataset info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-semibold text-white">{ds.label}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                        ds.color === 'blue'
                          ? 'bg-blue-900/50 text-blue-300'
                          : 'bg-amber-900/50 text-amber-300'
                      }`}>{ds.badge}</span>
                      <span className="text-xs text-gray-500">{ds.years}</span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">{ds.desc}</p>
                    {lidarLayer === 'dsm' && !ds.dsm && (
                      <p className="text-xs text-amber-600 mt-0.5">DSM falls back to composite for this snapshot</p>
                    )}
                  </div>

                  {/* Coverage */}
                  <div className="shrink-0">
                    <CoverageBadge id={ds.id} />
                  </div>
                </button>
              )
            })}
          </div>

          {/* Footer: link to EA bulk download */}
          <div className="px-4 py-2.5 bg-gray-950/50 border-t border-gray-800 flex items-center gap-2">
            <svg className="w-3 h-3 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="text-xs text-gray-500">
              Older survey years (1998–2021) are available for{' '}
              <a href="https://environment.data.gov.uk/DefraDataDownload/?Mode=survey" target="_blank" rel="noopener noreferrer"
                 className="text-blue-400 hover:text-blue-300 underline underline-offset-2"
                 onClick={e => e.stopPropagation()}>
                bulk download from the EA
              </a>
            </p>
          </div>
        </div>
      )}

      {/* Collapsed toggle bar */}
      <div
        onClick={() => setExpanded(e => !e)}
        className="mx-3 mb-2 bg-gray-900/90 border border-gray-700 rounded-xl backdrop-blur-sm
                   flex items-center px-3 py-2 gap-3 cursor-pointer hover:bg-gray-800/90 transition-colors
                   shadow-lg"
      >
        {/* Clock icon */}
        <svg className="w-4 h-4 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>

        {/* Current dataset label */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-xs font-medium text-white">{selectedDs.label}</span>
          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
            selectedDs.color === 'blue'
              ? 'bg-blue-900/50 text-blue-300'
              : 'bg-amber-900/50 text-amber-300'
          }`}>{selectedDs.badge}</span>
          <span className="text-xs text-gray-500 hidden sm:block">{selectedDs.years}</span>
        </div>

        {/* Inline coverage status for the active dataset */}
        <div className="shrink-0">
          <CoverageBadge id={selectedDs.id} />
        </div>

        {/* Dataset dots */}
        <div className="flex items-center gap-1 shrink-0">
          {DATASETS.map(ds => (
            <div key={ds.id} className={`w-1.5 h-1.5 rounded-full transition-colors ${
              ds.id === lidarDataset
                ? ds.color === 'blue' ? 'bg-blue-400' : 'bg-amber-400'
                : 'bg-gray-600'
            }`} />
          ))}
        </div>

        {/* Chevron */}
        <svg className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
             fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" />
        </svg>
      </div>
    </div>
  )
}
