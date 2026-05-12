import { useState, useCallback } from 'react'
import { prefetchWaypoints } from '../lib/prefetch'

export default function TourPanel({ waypoints, setWaypoints, currentMapView, setFlyToTarget }) {
  const [collapsed,   setCollapsed]   = useState(false)
  const [adding,      setAdding]      = useState(false)
  const [prefetching, setPrefetching] = useState(false)
  const [prefetchMsg, setPrefetchMsg] = useState(null) // null | string
  const [newName,   setNewName]   = useState('')

  const persist = useCallback((next) => {
    setWaypoints(next)
    try { localStorage.setItem('lidar-tour-waypoints', JSON.stringify(next)) } catch {}
  }, [setWaypoints])

  const saveWaypoint = useCallback(() => {
    if (!newName.trim() || !currentMapView) return
    const wp = {
      id:      Date.now().toString(),
      name:    newName.trim(),
      center:  [currentMapView.lng, currentMapView.lat],
      zoom:    currentMapView.zoom    ?? 14,
      bearing: currentMapView.bearing ?? 0,
      pitch:   currentMapView.pitch   ?? 0,
    }
    persist([...waypoints, wp])
    setNewName('')
    setAdding(false)
  }, [newName, currentMapView, waypoints, persist])

  const deleteWaypoint = useCallback((id) => {
    persist(waypoints.filter(w => w.id !== id))
  }, [waypoints, persist])

  const handlePrefetch = useCallback(async () => {
    if (waypoints.length === 0 || prefetching) return
    setPrefetching(true)
    setPrefetchMsg('Starting…')
    try {
      await prefetchWaypoints(waypoints, (done, total) => {
        setPrefetchMsg(`Caching… ${done} / ${total}`)
      })
      setPrefetchMsg('All tiles cached — ready for offline use')
    } catch (err) {
      setPrefetchMsg(err.message)
    } finally {
      setPrefetching(false)
    }
  }, [waypoints, prefetching])

  const flyTo = useCallback((wp) => {
    setFlyToTarget({
      center:    wp.center,
      zoom:      wp.zoom,
      bearing:   wp.bearing,
      pitch:     wp.pitch,
      duration:  2500,
      essential: true,
    })
  }, [setFlyToTarget])

  return (
    <div className={`
      absolute bottom-20 left-3 z-20
      bg-gray-900/95 backdrop-blur-sm
      border border-gray-700 rounded-xl shadow-2xl
      transition-all duration-300 ease-in-out
      ${collapsed ? 'w-10' : 'w-72'}
    `}>
      {/* Expand / collapse toggle */}
      <button
        onClick={() => setCollapsed(c => !c)}
        className="absolute -right-3 top-3 w-6 h-6 rounded-full bg-gray-700 border border-gray-600
                   flex items-center justify-center hover:bg-gray-600 transition-colors z-10"
        title={collapsed ? 'Expand tour panel' : 'Collapse tour panel'}
      >
        <svg
          className={`w-3 h-3 text-gray-300 transition-transform duration-300 ${collapsed ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
        </svg>
      </button>

      {collapsed ? (
        /* Collapsed icon */
        <div className="p-2.5 flex justify-center">
          <svg className="w-5 h-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </div>
      ) : (
        <div className="p-4">
          {/* Header */}
          <div className="flex items-center gap-2 pb-3 border-b border-gray-700 mb-3">
            <svg className="w-4 h-4 text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-sm font-semibold text-white">Presentation Tour</span>
            <span className="ml-auto text-xs text-gray-500">
              {waypoints.length} stop{waypoints.length !== 1 ? 's' : ''}
            </span>
          </div>

          {/* Empty state */}
          {waypoints.length === 0 && !adding && (
            <p className="text-xs text-gray-500 text-center py-3 leading-relaxed">
              Navigate to a site, then save it as a tour stop for your presentation.
            </p>
          )}

          {/* Waypoint list */}
          {waypoints.length > 0 && (
            <div className="space-y-1.5 mb-3 max-h-60 overflow-y-auto pr-0.5">
              {waypoints.map((wp, i) => (
                <div
                  key={wp.id}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-gray-800/60
                             hover:bg-gray-800 transition-colors group"
                >
                  <span className="text-xs font-mono text-gray-500 shrink-0 w-4 text-right select-none">
                    {i + 1}
                  </span>
                  <span className="text-xs text-gray-200 flex-1 truncate" title={wp.name}>
                    {wp.name}
                  </span>
                  {/* Fly-to button */}
                  <button
                    onClick={() => flyTo(wp)}
                    title="Fly to this stop"
                    className="shrink-0 text-amber-400 hover:text-amber-300 transition-colors
                               opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </button>
                  {/* Delete button */}
                  <button
                    onClick={() => deleteWaypoint(wp.id)}
                    title="Remove this stop"
                    className="shrink-0 text-gray-600 hover:text-red-400 transition-colors
                               opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Keyboard shortcut hint */}
          {waypoints.length > 0 && (
            <p className="text-xs text-gray-600 mb-2 leading-relaxed">
              Press <kbd className="px-1 py-0.5 bg-gray-700 rounded text-gray-400 font-mono text-xs">1</kbd>–<kbd className="px-1 py-0.5 bg-gray-700 rounded text-gray-400 font-mono text-xs">{Math.min(waypoints.length, 9)}</kbd> to fly to a stop.
            </p>
          )}

          {/* Add waypoint form */}
          {adding ? (
            <div className={`${waypoints.length > 0 ? 'pt-3 border-t border-gray-700' : ''}`}>
              <input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') saveWaypoint()
                  if (e.key === 'Escape') { setAdding(false); setNewName('') }
                }}
                placeholder="Name this stop…"
                autoFocus
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-3 py-2
                           text-xs text-white placeholder-gray-500
                           focus:outline-none focus:border-amber-500 transition-colors"
              />
              <div className="flex gap-2 mt-2">
                <button
                  onClick={saveWaypoint}
                  disabled={!newName.trim()}
                  className="flex-1 py-1.5 text-xs font-medium rounded-lg
                             bg-amber-600 hover:bg-amber-500 text-white
                             disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Save stop
                </button>
                <button
                  onClick={() => { setAdding(false); setNewName('') }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg
                             bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setAdding(true)}
              className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium
                         border border-dashed border-gray-600 rounded-lg text-gray-400
                         hover:border-amber-500/60 hover:text-amber-400 transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Save current view as stop
            </button>
          )}

          {/* Prefetch / offline cache */}
          {waypoints.length > 0 && !adding && (
            <div className="mt-3 pt-3 border-t border-gray-700">
              <button
                onClick={handlePrefetch}
                disabled={prefetching}
                className={`w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium
                           rounded-lg border transition-colors
                           ${prefetching
                             ? 'border-blue-700/50 text-blue-400 cursor-wait'
                             : 'border-gray-600 text-gray-400 hover:border-blue-500/60 hover:text-blue-400'
                           }`}
              >
                {prefetching ? (
                  <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                )}
                {prefetching ? 'Caching tiles…' : 'Cache tiles for offline use'}
              </button>
              {prefetchMsg && (
                <p className={`text-xs mt-1.5 text-center leading-relaxed
                              ${prefetchMsg.startsWith('All') ? 'text-green-400' : 'text-gray-500'}`}>
                  {prefetchMsg}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
