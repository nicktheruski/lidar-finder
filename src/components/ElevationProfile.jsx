import { useState, useRef, useCallback } from 'react'

const VW  = 1000
const VH  = 140
const PAD = { top: 10, right: 24, bottom: 32, left: 52 }

const CHART_W = VW - PAD.left - PAD.right
const CHART_H = VH - PAD.top  - PAD.bottom

function fmtDist(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`
}

function niceStep(range, n) {
  const raw  = range / n
  const mag  = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const nice = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10
  return nice * mag
}

export default function ElevationProfile({ data, isLoading, profileLine, onClose }) {
  const [hover, setHover] = useState(null)
  const svgRef = useRef(null)

  // ── Derived chart metrics ───────────────────────────────────────────────
  let minE = 0, maxE = 100, totalDist = 1000
  let minIdx = 0, quarryDepth = 0
  let interpCount = 0, terrariumCount = 0

  if (data?.length > 1) {
    const elevs = data.map(d => d.elevation)
    minE      = Math.min(...elevs)
    maxE      = Math.max(...elevs)
    totalDist = data[data.length - 1].distance

    minIdx = elevs.indexOf(minE)
    const startElev        = data[0].elevation
    const endElev          = data[data.length - 1].elevation
    const surfaceAtMin     = startElev + (endElev - startElev) * (data[minIdx].distance / totalDist)
    quarryDepth            = Math.round(surfaceAtMin - minE)

    for (const d of data) {
      if (d.source === 'interp')    interpCount++
      else if (d.source === 'terrarium') terrariumCount++
    }
  }

  const totalSamples   = data?.length ?? 0
  const degradedFrac   = totalSamples ? (interpCount + terrariumCount) / totalSamples : 0
  const showQualityBadge = totalSamples > 0 && degradedFrac >= 0.05

  const rangeE      = Math.max(maxE - minE, 1)
  const displayMin  = minE - rangeE * 0.08
  const displayMax  = maxE + rangeE * 0.08
  const displayRange = displayMax - displayMin

  const xS = d => PAD.left + (d / totalDist) * CHART_W
  const yS = e => PAD.top  + CHART_H - ((e - displayMin) / displayRange) * CHART_H

  // Y-axis ticks
  const step      = niceStep(rangeE, 4)
  const firstTick = Math.floor(minE / step) * step
  const ticks     = []
  for (let t = firstTick; t <= maxE + step; t += step) {
    if (t >= displayMin && t <= displayMax) ticks.push(t)
  }

  // SVG paths
  let linePath = '', areaPath = '', surfacePath = ''
  if (data?.length > 1) {
    const pts = data.map((d, i) =>
      `${i === 0 ? 'M' : 'L'}${xS(d.distance).toFixed(1)},${yS(d.elevation).toFixed(1)}`
    ).join(' ')
    linePath    = pts
    areaPath    = `${pts} L${xS(totalDist).toFixed(1)},${(PAD.top + CHART_H).toFixed(1)} L${xS(0).toFixed(1)},${(PAD.top + CHART_H).toFixed(1)} Z`
    const startElev = data[0].elevation
    const endElev   = data[data.length - 1].elevation
    surfacePath = `M${xS(0).toFixed(1)},${yS(startElev).toFixed(1)} L${xS(totalDist).toFixed(1)},${yS(endElev).toFixed(1)}`
  }

  // Hover handler — converts DOM coords to viewBox coords to find nearest point
  const handleSvgMouseMove = useCallback((e) => {
    if (!data?.length || !svgRef.current) return
    const rect  = svgRef.current.getBoundingClientRect()
    const svgX  = ((e.clientX - rect.left) / rect.width) * VW
    const dist  = ((svgX - PAD.left) / CHART_W) * (data[data.length - 1]?.distance ?? 1)
    const found = data.reduce((best, d) =>
      Math.abs(d.distance - dist) < Math.abs(best.distance - dist) ? d : best, data[0])
    setHover(found)
  }, [data])

  const hoverX = hover ? xS(hover.distance) : 0
  const hoverY = hover ? yS(hover.elevation) : 0

  // X-axis label positions
  const xLabels = [0, 0.25, 0.5, 0.75, 1]

  return (
    <div className="absolute bottom-20 left-0 right-0 z-20 px-2 pointer-events-auto">
      <div className="bg-gray-900/97 border border-gray-700 rounded-xl shadow-2xl backdrop-blur-sm overflow-hidden">

        {/* ── Header bar ─────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-700/60">
          <div className="flex items-center gap-2">
            {/* Mountain icon */}
            <svg className="w-4 h-4 text-cyan-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M3 20l5.5-9 3.5 5.5 2.5-4L21 20H3z" />
            </svg>
            <span className="text-sm font-semibold text-white">Elevation Cross-Section</span>
          </div>

          {/* Stats */}
          {data?.length > 1 && (
            <div className="flex items-center gap-5 text-xs text-gray-400 mx-4">
              <span>
                Length&nbsp;<span className="text-white font-mono">{fmtDist(totalDist)}</span>
              </span>
              <span>
                Min&nbsp;<span className="text-cyan-300 font-mono">{Math.round(minE)} m</span>
              </span>
              <span>
                Max&nbsp;<span className="text-green-300 font-mono">{Math.round(maxE)} m</span>
              </span>
              <span>
                Relief&nbsp;<span className="text-amber-300 font-mono">{Math.round(maxE - minE)} m</span>
              </span>
              {quarryDepth > 2 && (
                <span className="flex items-center gap-1">
                  <span className="text-red-400">▼</span>
                  Depth below surface&nbsp;
                  <span className="text-red-300 font-mono font-bold">{quarryDepth} m</span>
                </span>
              )}
              {showQualityBadge && (
                <span
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-900/40
                             border border-amber-700/50 text-amber-300"
                  title={
                    `${terrariumCount} of ${totalSamples} samples used the global ~30 m DEM (outside EA coverage or after retry exhaustion); ` +
                    `${interpCount} samples were interpolated across failed requests. ` +
                    `Higher counts mean parts of this profile are smoothed.`
                  }
                >
                  ⚠ Mixed-source ({Math.round(degradedFrac * 100)}%)
                </span>
              )}
            </div>
          )}

          {/* Close */}
          <button
            onClick={onClose}
            className="ml-auto text-gray-500 hover:text-white transition-colors p-1 rounded hover:bg-gray-700/50"
            title="Close profile"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ── Chart body ─────────────────────────────────────────────────── */}
        {isLoading ? (
          <div className="h-36 flex items-center justify-center gap-3">
            <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-400">Sampling elevation data…</span>
          </div>
        ) : data?.length > 1 ? (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VW} ${VH}`}
            className="w-full select-none"
            style={{ height: '144px', display: 'block' }}
            onMouseMove={handleSvgMouseMove}
            onMouseLeave={() => setHover(null)}
          >
            <defs>
              <linearGradient id="elev-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"   stopColor="#22d3ee" stopOpacity="0.30" />
                <stop offset="100%" stopColor="#0c4a6e" stopOpacity="0.04" />
              </linearGradient>
            </defs>

            {/* Y-axis grid + labels */}
            {ticks.map(t => (
              <g key={t}>
                <line
                  x1={PAD.left} y1={yS(t).toFixed(1)}
                  x2={VW - PAD.right} y2={yS(t).toFixed(1)}
                  stroke="rgba(255,255,255,0.06)" strokeWidth="1"
                />
                <text
                  x={PAD.left - 6} y={yS(t) + 3.5}
                  textAnchor="end" fill="rgba(255,255,255,0.38)"
                  fontSize="9.5" fontFamily="system-ui,sans-serif"
                >
                  {Math.round(t)} m
                </text>
              </g>
            ))}

            {/* Original surface reference line (when quarry is visible) */}
            {quarryDepth > 2 && (
              <path
                d={surfacePath}
                fill="none"
                stroke="rgba(255,255,255,0.18)"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
            )}

            {/* Area fill under profile */}
            <path d={areaPath} fill="url(#elev-fill)" />

            {/* Profile line */}
            <path
              d={linePath}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Quarry depth annotation — vertical dashed line + label at minimum */}
            {quarryDepth > 2 && (
              <g>
                <line
                  x1={xS(data[minIdx].distance).toFixed(1)} y1={PAD.top}
                  x2={xS(data[minIdx].distance).toFixed(1)} y2={PAD.top + CHART_H}
                  stroke="rgba(248,113,113,0.45)"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
                <rect
                  x={xS(data[minIdx].distance) - 26}
                  y={yS(data[minIdx].elevation) - 20}
                  width="52" height="16" rx="4"
                  fill="rgba(17,24,39,0.88)"
                  stroke="rgba(248,113,113,0.4)" strokeWidth="1"
                />
                <text
                  x={xS(data[minIdx].distance)}
                  y={yS(data[minIdx].elevation) - 9}
                  textAnchor="middle"
                  fill="#fca5a5"
                  fontSize="9" fontFamily="system-ui,sans-serif" fontWeight="600"
                >
                  ▼ {quarryDepth} m deep
                </text>
              </g>
            )}

            {/* X-axis labels: A, quarter points, B */}
            {xLabels.map(t => (
              <text
                key={t}
                x={xS(t * totalDist)}
                y={PAD.top + CHART_H + 20}
                textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}
                fill={t === 0 || t === 1 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.28)'}
                fontSize={t === 0 || t === 1 ? '10' : '9'}
                fontFamily="system-ui,sans-serif"
                fontWeight={t === 0 || t === 1 ? '600' : '400'}
              >
                {t === 0 ? 'A' : t === 1 ? 'B' : fmtDist(t * totalDist)}
              </text>
            ))}

            {/* Endpoint dots on the profile */}
            <circle
              cx={xS(0)} cy={yS(data[0].elevation)}
              r="5" fill="#22d3ee" stroke="white" strokeWidth="1.5"
            />
            <circle
              cx={xS(totalDist)} cy={yS(data[data.length - 1].elevation)}
              r="5" fill="#4ade80" stroke="white" strokeWidth="1.5"
            />

            {/* Hover vertical rule + tooltip */}
            {hover && (
              <g>
                <line
                  x1={hoverX.toFixed(1)} y1={PAD.top}
                  x2={hoverX.toFixed(1)} y2={PAD.top + CHART_H}
                  stroke="rgba(255,255,255,0.25)" strokeWidth="1"
                />
                <circle cx={hoverX} cy={hoverY} r="4" fill="white" />
                {/* Tooltip bubble — flip left when near right edge */}
                {(() => {
                  const tipW  = 110
                  const tipH  = 20
                  const tipX  = hoverX + 8 + tipW > VW - PAD.right
                    ? hoverX - tipW - 8
                    : hoverX + 8
                  const tipY  = Math.max(hoverY - tipH / 2, PAD.top)
                  return (
                    <g>
                      <rect
                        x={tipX} y={tipY}
                        width={tipW} height={tipH} rx="4"
                        fill="rgba(17,24,39,0.95)"
                        stroke="rgba(255,255,255,0.15)" strokeWidth="1"
                      />
                      <text
                        x={tipX + 7} y={tipY + 13.5}
                        fill="white" fontSize="10" fontFamily="system-ui,sans-serif"
                      >
                        {Math.round(hover.elevation)} m · {fmtDist(hover.distance)}
                      </text>
                    </g>
                  )
                })()}
              </g>
            )}
          </svg>
        ) : (
          /* Waiting for second click */
          <div className="h-20 flex items-center justify-center">
            <span className="text-sm text-gray-500">
              {profileLine?.start ? 'Click the map to place end point B' : 'Click the map to place start point A'}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
