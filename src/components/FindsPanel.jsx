import { useState, useCallback, useMemo } from 'react'
import {
  FIND_COLORS,
  exportGeoJSON,
  exportKML,
  makeFind,
} from '../lib/finds'
import { estimateVolume } from '../lib/volume'
import { DATASETS } from './YearTimeline'

/**
 * FindsPanel — list, edit, export marked features.
 *
 * Drawing flow:
 *   1. User clicks "Mark point" or "Mark area" → enters drawMode
 *   2. MapContainer's click handler invokes onMapClick (a callback the parent
 *      wires up). For points, one click commits. For polygons, multiple clicks
 *      build a ring; "Finish" or double-click closes it.
 *
 * Volume estimation runs against the EA WMS Elevation layer. It samples a
 * 24×24 grid inside the polygon plus 32 perimeter points → ~600 GetFeatureInfo
 * requests in parallel batches; takes 5–30 s for typical sites.
 */
export default function FindsPanel({
  finds, setFinds,
  drawMode, setDrawMode,
  drawingPolygon, setDrawingPolygon,
  setFlyToTarget,
  lidarLayer, lidarDataset,
  collapsed, setCollapsed,
}) {
  const [selectedId, setSelectedId] = useState(null)
  const [volumeProgress, setVolumeProgress] = useState(null) // { id, pct } | null
  const [error, setError] = useState(null)

  const persist = useCallback((next) => {
    setFinds(next)
  }, [setFinds])

  const updateFind = useCallback((id, patch) => {
    persist(finds.map(f => f.id === id ? { ...f, ...patch } : f))
  }, [finds, persist])

  const deleteFind = useCallback((id) => {
    persist(finds.filter(f => f.id !== id))
    if (selectedId === id) setSelectedId(null)
  }, [finds, persist, selectedId])

  const flyToFind = useCallback((f) => {
    const center = f.type === 'point'
      ? f.coords
      : centroid(f.coords)
    setFlyToTarget({ center, zoom: 16, duration: 1500, essential: true })
  }, [setFlyToTarget])

  const finishPolygon = useCallback(() => {
    if (drawingPolygon && drawingPolygon.length >= 3) {
      const newFind = makeFind({
        type:   'polygon',
        coords: drawingPolygon,
        name:   `Find #${finds.length + 1}`,
      })
      persist([...finds, newFind])
      setSelectedId(newFind.id)
    }
    setDrawingPolygon(null)
    setDrawMode(null)
  }, [drawingPolygon, finds, persist, setDrawingPolygon, setDrawMode])

  const cancelDrawing = useCallback(() => {
    setDrawingPolygon(null)
    setDrawMode(null)
  }, [setDrawingPolygon, setDrawMode])

  const computeVolume = useCallback(async (find) => {
    setError(null)
    setVolumeProgress({ id: find.id, pct: 0 })
    const ds  = DATASETS.find(d => d.id === lidarDataset) ?? DATASETS[0]
    const cfg = (lidarLayer === 'dsm' && ds.dsm) ? ds.dsm : ds.dtm
    try {
      const v = await estimateVolume(find.coords, {
        endpoint: cfg.endpoint,
        layer:    cfg.elevationLayer,
        onProgress: pct => setVolumeProgress({ id: find.id, pct }),
      })
      updateFind(find.id, { volume: v })
    } catch (err) {
      setError(err.message ?? 'Volume calculation failed')
    } finally {
      setVolumeProgress(null)
    }
  }, [lidarLayer, lidarDataset, updateFind])

  const totalArea = useMemo(() =>
    finds.filter(f => f.type === 'polygon').length, [finds])

  return (
    <div className={`
      absolute top-16 left-3 z-20
      bg-gray-900/95 backdrop-blur-sm
      border border-gray-700 rounded-xl shadow-2xl
      transition-all duration-300 ease-in-out
      flex flex-col
      ${collapsed ? 'w-10' : 'w-72'}
    `} style={{ maxHeight: 'calc(100vh - 5rem)' }}>
      <button
        onClick={() => setCollapsed(c => !c)}
        className="absolute -right-3 top-3 w-6 h-6 rounded-full bg-gray-700 border border-gray-600
                   flex items-center justify-center hover:bg-gray-600 transition-colors z-10"
        title={collapsed ? 'Expand finds panel' : 'Collapse finds panel'}
      >
        <svg className={`w-3 h-3 text-gray-300 transition-transform duration-300 ${collapsed ? '' : 'rotate-180'}`}
             fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {collapsed ? (
        <div className="p-2.5 flex justify-center">
          <svg className="w-5 h-5 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M5 5l5 5m0 0l5-5m-5 5v9" />
            <circle cx="10" cy="19" r="2" strokeWidth={2} />
          </svg>
        </div>
      ) : (
        <div className="p-4 space-y-3 overflow-y-auto min-h-0">
          {/* Header */}
          <div className="flex items-center gap-2 pb-2 border-b border-gray-700">
            <svg className="w-4 h-4 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-sm font-semibold text-white">Finds</span>
            <span className="ml-auto text-xs text-gray-500">
              {finds.length} marked
            </span>
          </div>

          {/* Drawing controls */}
          {drawMode == null ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setDrawMode('point')}
                className="flex flex-col items-center gap-1 py-2 px-2 rounded-lg
                           bg-gray-800/60 border border-gray-600/50 text-gray-200
                           hover:border-rose-500/60 hover:text-rose-300 transition-colors"
                title="Click the map to drop a marker"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="text-xs">Mark point</span>
              </button>
              <button
                onClick={() => setDrawMode('polygon')}
                className="flex flex-col items-center gap-1 py-2 px-2 rounded-lg
                           bg-gray-800/60 border border-gray-600/50 text-gray-200
                           hover:border-rose-500/60 hover:text-rose-300 transition-colors"
                title="Click to add vertices, then Finish to close"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4 4l8 4 6 -3 2 8 -10 5 -6 -3z" />
                </svg>
                <span className="text-xs">Mark area</span>
              </button>
            </div>
          ) : drawMode === 'point' ? (
            <div className="px-3 py-2 bg-rose-900/30 border border-rose-700/40 rounded-lg
                            text-xs text-rose-300 flex items-center gap-2">
              <span>Click the map to drop a marker</span>
              <button onClick={() => setDrawMode(null)}
                className="ml-auto text-rose-400 hover:text-rose-200">cancel</button>
            </div>
          ) : (
            <div className="px-3 py-2 bg-rose-900/30 border border-rose-700/40 rounded-lg space-y-1.5">
              <div className="text-xs text-rose-300">
                {drawingPolygon?.length ?? 0} vertices placed.&nbsp;
                {drawingPolygon?.length >= 3 ? 'Finish to close.' : 'Add at least 3 points.'}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={finishPolygon}
                  disabled={(drawingPolygon?.length ?? 0) < 3}
                  className="flex-1 py-1 text-xs rounded bg-rose-600 hover:bg-rose-500 text-white
                             disabled:opacity-40 disabled:cursor-not-allowed"
                >Finish</button>
                <button
                  onClick={cancelDrawing}
                  className="px-2 py-1 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
                >Cancel</button>
              </div>
            </div>
          )}

          {error && (
            <div className="text-xs px-3 py-2 bg-red-900/30 border border-red-700/40 rounded-lg text-red-300">
              {error}
            </div>
          )}

          {/* Finds list */}
          {finds.length === 0 && drawMode == null && (
            <p className="text-xs text-gray-500 text-center py-2 leading-relaxed">
              No finds yet. Mark a quarry, earthwork, or pit and it will appear here.
            </p>
          )}

          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
            {finds.map(f => (
              <FindRow
                key={f.id}
                find={f}
                selected={selectedId === f.id}
                onSelect={() => setSelectedId(s => s === f.id ? null : f.id)}
                onUpdate={patch => updateFind(f.id, patch)}
                onDelete={() => deleteFind(f.id)}
                onFlyTo={() => flyToFind(f)}
                onComputeVolume={() => computeVolume(f)}
                volumeProgress={volumeProgress?.id === f.id ? volumeProgress.pct : null}
              />
            ))}
          </div>

          {/* Export */}
          {finds.length > 0 && (
            <div className="pt-3 border-t border-gray-700 flex gap-2">
              <button
                onClick={() => exportGeoJSON(finds)}
                className="flex-1 py-1.5 text-xs rounded-lg bg-gray-800 border border-gray-600
                           hover:border-rose-500 hover:text-rose-300 text-gray-300 transition-colors"
              >GeoJSON</button>
              <button
                onClick={() => exportKML(finds)}
                className="flex-1 py-1.5 text-xs rounded-lg bg-gray-800 border border-gray-600
                           hover:border-rose-500 hover:text-rose-300 text-gray-300 transition-colors"
              >KML</button>
            </div>
          )}

          <p className="text-xs text-gray-600 leading-relaxed pt-1">
            Marks persist in your browser. Volumes use EA 1m elevation samples
            against the perimeter median.
          </p>
        </div>
      )}
    </div>
  )
}

function FindRow({ find, selected, onSelect, onUpdate, onDelete, onFlyTo, onComputeVolume, volumeProgress }) {
  return (
    <div className={`rounded-lg border ${selected ? 'border-rose-500/60 bg-rose-900/15' : 'border-gray-700/60 bg-gray-800/40'}`}>
      <div className="flex items-center gap-2 px-2.5 py-2">
        <span
          className="w-3 h-3 rounded-full shrink-0 border border-white/30"
          style={{ backgroundColor: find.color }}
        />
        <button
          onClick={onSelect}
          className="text-xs text-gray-100 flex-1 text-left truncate"
          title={find.name}
        >{find.name}</button>
        <span className="text-xs text-gray-500 uppercase shrink-0">
          {find.type === 'point' ? 'PT' : 'AREA'}
        </span>
        <button onClick={onFlyTo} title="Fly to" className="text-rose-400 hover:text-rose-300 shrink-0">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </button>
      </div>
      {selected && (
        <div className="px-2.5 pb-2.5 space-y-2 text-xs">
          <input
            value={find.name}
            onChange={e => onUpdate({ name: e.target.value })}
            className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1
                       text-gray-200 focus:outline-none focus:border-rose-500"
          />
          <textarea
            value={find.notes}
            onChange={e => onUpdate({ notes: e.target.value })}
            placeholder="Notes…"
            rows={2}
            className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1
                       text-gray-300 focus:outline-none focus:border-rose-500 resize-none"
          />
          <div className="flex items-center gap-1.5">
            {FIND_COLORS.map(c => (
              <button key={c.id}
                onClick={() => onUpdate({ color: c.id })}
                title={c.label}
                className={`w-5 h-5 rounded-full border-2 ${find.color === c.id ? 'border-white' : 'border-transparent'}`}
                style={{ backgroundColor: c.id }}
              />
            ))}
          </div>

          {find.type === 'polygon' && (
            <div className="pt-1.5 border-t border-gray-700/60">
              {find.volume ? (
                <div className="space-y-1 text-gray-300">
                  <div>Reference elevation: <span className="text-cyan-300 font-mono">{find.volume.refElev.toFixed(1)} m</span></div>
                  <div>Plan area: <span className="text-cyan-300 font-mono">{formatArea(find.volume.areaM2)}</span></div>
                  <div>Excavated: <span className="text-rose-300 font-mono">{formatVolume(find.volume.excavated)}</span></div>
                  <div>Fill / above: <span className="text-emerald-300 font-mono">{formatVolume(find.volume.fill)}</span></div>
                  <button onClick={onComputeVolume} className="text-rose-400 hover:text-rose-300 text-xs">recompute</button>
                </div>
              ) : volumeProgress != null ? (
                <div className="space-y-1">
                  <div className="text-gray-400">Sampling EA elevation… {Math.round(volumeProgress * 100)}%</div>
                  <div className="h-1 bg-gray-800 rounded">
                    <div className="h-1 bg-rose-500 rounded" style={{ width: `${volumeProgress * 100}%` }} />
                  </div>
                </div>
              ) : (
                <button
                  onClick={onComputeVolume}
                  className="w-full py-1.5 rounded bg-gray-900 border border-gray-700
                             hover:border-rose-500 hover:text-rose-300 text-gray-300"
                >Estimate excavated volume</button>
              )}
            </div>
          )}

          <button
            onClick={onDelete}
            className="w-full py-1 rounded bg-gray-900 border border-red-900/50
                       text-red-400 hover:bg-red-900/30 text-xs"
          >Delete</button>
        </div>
      )}
    </div>
  )
}

function centroid(ring) {
  let lat = 0, lng = 0
  for (const [a, b] of ring) { lng += a; lat += b }
  return [lng / ring.length, lat / ring.length]
}

function formatVolume(m3) {
  if (m3 >= 1_000_000) return `${(m3 / 1_000_000).toFixed(2)} million m³`
  if (m3 >= 10_000)    return `${(m3 / 1000).toFixed(1)} thousand m³`
  return `${Math.round(m3)} m³`
}

function formatArea(m2) {
  if (m2 >= 1_000_000) return `${(m2 / 1_000_000).toFixed(2)} km²`
  if (m2 >= 10_000)    return `${(m2 / 10_000).toFixed(2)} ha`
  return `${Math.round(m2)} m²`
}
