import { useState, useRef, useCallback } from 'react'
import { NLS_SERIES } from '../lib/nlsSeries'

// ---------------------------------------------------------------------------
// Sun compass dial — drag or click to set illumination direction
// ---------------------------------------------------------------------------

function SunCompassDial({ azimuth, onChange }) {
  const svgRef = useRef(null)

  const computeAngle = useCallback((clientX, clientY) => {
    const svg = svgRef.current
    if (!svg) return 0
    const rect = svg.getBoundingClientRect()
    const x = clientX - (rect.left + rect.width  / 2)
    const y = clientY - (rect.top  + rect.height / 2)
    return Math.round((Math.atan2(x, -y) * 180 / Math.PI + 360) % 360)
  }, [])

  const handlePointerDown = useCallback((e) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    onChange(computeAngle(e.clientX, e.clientY))
  }, [computeAngle, onChange])

  const handlePointerMove = useCallback((e) => {
    if (e.buttons !== 1) return
    onChange(computeAngle(e.clientX, e.clientY))
  }, [computeAngle, onChange])

  const SIZE = 110
  const CX = SIZE / 2, CY = SIZE / 2, R = 40

  // Position of sun indicator on the circle edge
  const rad  = (azimuth - 90) * Math.PI / 180
  const sunX = CX + R * Math.cos(rad)
  const sunY = CY + R * Math.sin(rad)

  return (
    <div className="flex flex-col items-center gap-2">
      <svg
        ref={svgRef}
        width={SIZE} height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="cursor-crosshair select-none touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
      >
        {/* Outer glow ring */}
        <circle cx={CX} cy={CY} r={R + 7}
          fill="rgba(0,0,0,0.25)"
          stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        {/* Main dial face */}
        <circle cx={CX} cy={CY} r={R}
          fill="rgba(15,23,42,0.85)"
          stroke="rgba(255,255,255,0.13)" strokeWidth="1.5" />

        {/* Tick marks — major every 90°, minor every 10° */}
        {Array.from({ length: 36 }, (_, i) => i * 10).map(a => {
          const isMajor = a % 90 === 0
          const isMid   = a % 45 === 0
          const r1 = isMajor ? R - 9 : isMid ? R - 6 : R - 3
          const ar = (a - 90) * Math.PI / 180
          return (
            <line key={a}
              x1={CX + r1 * Math.cos(ar)} y1={CY + r1 * Math.sin(ar)}
              x2={CX + R  * Math.cos(ar)} y2={CY + R  * Math.sin(ar)}
              stroke={isMajor ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.12)'}
              strokeWidth={isMajor ? 1.5 : 0.75}
            />
          )
        })}

        {/* Cardinal labels */}
        {[
          { a: 0,   label: 'N', color: '#ef4444' },
          { a: 90,  label: 'E', color: 'rgba(255,255,255,0.42)' },
          { a: 180, label: 'S', color: 'rgba(255,255,255,0.42)' },
          { a: 270, label: 'W', color: 'rgba(255,255,255,0.42)' },
        ].map(({ a, label, color }) => {
          const ar = (a - 90) * Math.PI / 180
          return (
            <text key={a}
              x={CX + (R - 13) * Math.cos(ar)}
              y={CY + (R - 13) * Math.sin(ar) + 3.5}
              textAnchor="middle"
              fill={color}
              fontSize="8" fontWeight="bold" fontFamily="system-ui"
            >
              {label}
            </text>
          )
        })}

        {/* Dashed beam from centre to sun */}
        <line
          x1={CX} y1={CY} x2={sunX} y2={sunY}
          stroke="rgba(251,191,36,0.4)" strokeWidth="1.5" strokeDasharray="2 2"
        />

        {/* Centre pivot */}
        <circle cx={CX} cy={CY} r="2.5" fill="rgba(255,255,255,0.22)" />

        {/* Sun glow halo */}
        <circle cx={sunX} cy={sunY} r="11" fill="rgba(251,191,36,0.10)" />
        {/* Sun body */}
        <circle cx={sunX} cy={sunY} r="7"  fill="#fbbf24" opacity="0.92" />
        {/* Sun highlight */}
        <circle cx={sunX} cy={sunY} r="3"  fill="white"   opacity="0.45" />
      </svg>

      {/* Fine-control slider + readout */}
      <div className="flex items-center gap-2 w-full">
        <input
          type="range" min={0} max={359} step={1}
          value={azimuth}
          onChange={e => onChange(parseInt(e.target.value, 10))}
          className="flex-1 accent-amber-500"
        />
        <span className="text-xs font-mono text-amber-300 w-10 text-right tabular-nums">
          {azimuth}°
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sidebar component
// ---------------------------------------------------------------------------

export default function Sidebar({
  lidarLayer, setLidarLayer,
  hillshadeExaggeration, setHillshadeExaggeration,
  terrain3D, setTerrain3D,
  lidarOpacity, setLidarOpacity,
  osOverlayEnabled, setOsOverlayEnabled,
  osSeriesId, setOsSeriesId,
  osOverlayOpacity, setOsOverlayOpacity,
  sunAzimuth, setSunAzimuth,
  slopeOverlay, setSlopeOverlay,
  slopeOpacity, setSlopeOpacity,
  lrmEnabled, setLrmEnabled,
  lrmRadius,  setLrmRadius,
  lrmOpacity, setLrmOpacity,
  svfEnabled, setSvfEnabled,
  svfStrength, setSvfStrength,
  svfOpacity, setSvfOpacity,
  multiHillshade, setMultiHillshade,
  multiHillshadeOpacity, setMultiHillshadeOpacity,
  contoursEnabled, setContoursEnabled,
  contourInterval, setContourInterval,
  elevationProfileMode, setElevationProfileMode,
  onCopyLink,
}) {
  const [collapsed, setCollapsed] = useState(false)

  return (
    <div className={`
      absolute top-16 right-3 z-20
      bg-gray-900/95 backdrop-blur-sm
      border border-gray-700 rounded-xl shadow-2xl
      transition-all duration-300 ease-in-out
      flex flex-col
      ${collapsed ? 'w-10' : 'w-72'}
    `} style={{ maxHeight: 'calc(100vh - 5rem)' }}>
      {/* Toggle button */}
      <button
        onClick={() => setCollapsed(c => !c)}
        className="absolute -left-3 top-3 w-6 h-6 rounded-full bg-gray-700 border border-gray-600
                   flex items-center justify-center hover:bg-gray-600 transition-colors z-10"
        title={collapsed ? 'Expand controls' : 'Collapse controls'}
      >
        <svg
          className={`w-3 h-3 text-gray-300 transition-transform duration-300 ${collapsed ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {!collapsed && (
        <div className="p-4 space-y-5 overflow-y-auto min-h-0">
          {/* Header */}
          <div className="flex items-center gap-2 pb-2 border-b border-gray-700">
            <svg className="w-4 h-4 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
            </svg>
            <span className="text-sm font-semibold text-white">Layer Controls</span>
          </div>

          {/* LiDAR Layer Switch */}
          <section>
            <label className="text-xs font-medium text-gray-400 uppercase tracking-wider mb-2 block">
              LiDAR Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'dtm', label: 'DTM', desc: 'Terrain Model' },
                { id: 'dsm', label: 'DSM', desc: 'Surface Model' },
              ].map(({ id, label, desc }) => (
                <button
                  key={id}
                  onClick={() => setLidarLayer(id)}
                  className={`
                    flex flex-col items-center py-2.5 px-2 rounded-lg border text-sm font-medium
                    transition-all duration-200
                    ${lidarLayer === id
                      ? 'bg-blue-600/30 border-blue-500 text-blue-200'
                      : 'bg-gray-800 border-gray-600 text-gray-300 hover:border-gray-500 hover:bg-gray-750'
                    }
                  `}
                >
                  <span className="font-bold">{label}</span>
                  <span className="text-xs opacity-70 mt-0.5">{desc}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-1.5">
              {lidarLayer === 'dtm'
                ? 'DTM shows bare earth — vegetation & buildings removed.'
                : 'DSM includes buildings, trees & all surface objects.'}
            </p>
          </section>

          {/* LiDAR Opacity */}
          <section>
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                LiDAR Opacity
              </label>
              <span className="text-xs font-mono text-blue-300">
                {Math.round(lidarOpacity * 100)}%
              </span>
            </div>
            <input
              type="range" min={0} max={1} step={0.01}
              value={lidarOpacity}
              onChange={e => setLidarOpacity(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </section>

          {/* Hillshade Exaggeration */}
          <section>
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                Hillshade Exaggeration
              </label>
              <span className="text-xs font-mono text-blue-300">
                {hillshadeExaggeration.toFixed(1)}×
              </span>
            </div>
            <input
              type="range" min={0} max={3} step={0.1}
              value={hillshadeExaggeration}
              onChange={e => setHillshadeExaggeration(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
            <div className="flex justify-between text-xs text-gray-600 mt-0.5">
              <span>Flat</span>
              <span>Exaggerated</span>
            </div>
          </section>

          {/* ── Light Direction ─────────────────────────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center gap-2 mb-3">
              <svg className="w-3.5 h-3.5 text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707M12 7a5 5 0 100 10 5 5 0 000-10z" />
              </svg>
              <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                Light Direction
              </label>
            </div>
            <SunCompassDial azimuth={sunAzimuth} onChange={setSunAzimuth} />
            <p className="text-xs text-gray-500 mt-2 leading-relaxed">
              Rotate to reveal features hidden by a single illumination angle.
              Quarry edges parallel to the default NW light become visible.
            </p>
          </section>

          {/* ── Slope / Cross-Illumination Overlay ──────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-orange-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                  Slope Analysis
                </label>
              </div>
              <button
                onClick={() => setSlopeOverlay(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${slopeOverlay ? 'bg-orange-600' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${slopeOverlay ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>

            {slopeOverlay && (
              <div className="space-y-2 mt-2">
                <div className="flex justify-between items-center">
                  <label className="text-xs text-gray-500">Intensity</label>
                  <span className="text-xs font-mono text-orange-400">
                    {Math.round(slopeOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range" min={0} max={1} step={0.05}
                  value={slopeOpacity}
                  onChange={e => setSlopeOpacity(parseFloat(e.target.value))}
                  className="w-full accent-orange-500"
                />
                <div className="text-xs bg-orange-900/20 border border-orange-700/30
                                rounded-lg px-3 py-2 text-orange-300 leading-relaxed">
                  Cross-illuminates 90° from light direction. Orange tones highlight
                  quarry walls, embankments &amp; earthworks invisible to the main light.
                </div>
              </div>
            )}
          </section>

          {/* ── Local Relief Model ──────────────────────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-cyan-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                </svg>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                  Local Relief Model
                </label>
              </div>
              <button
                onClick={() => setLrmEnabled(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${lrmEnabled ? 'bg-cyan-600' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${lrmEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>

            {lrmEnabled && (
              <div className="space-y-3 mt-2">
                {/* Smoothing radius */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs text-gray-500">Smoothing radius</label>
                    <span className="text-xs font-mono text-cyan-400">{lrmRadius} px</span>
                  </div>
                  <input
                    type="range" min={20} max={150} step={5}
                    value={lrmRadius}
                    onChange={e => setLrmRadius(parseInt(e.target.value, 10))}
                    className="w-full accent-cyan-500"
                  />
                  <div className="flex justify-between text-xs text-gray-600 mt-0.5">
                    <span>Fine detail</span>
                    <span>Broad features</span>
                  </div>
                </div>

                {/* Opacity */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs text-gray-500">Opacity</label>
                    <span className="text-xs font-mono text-cyan-400">
                      {Math.round(lrmOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range" min={0} max={1} step={0.05}
                    value={lrmOpacity}
                    onChange={e => setLrmOpacity(parseFloat(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div className="text-xs bg-cyan-900/20 border border-cyan-700/30
                                rounded-lg px-3 py-2 text-cyan-300 leading-relaxed">
                  Strips out the hillside gradient and shows only micro-relief.
                  Shallow quarry terraces &amp; pits invisible on normal hillshade
                  appear clearly.
                </div>
              </div>
            )}
          </section>

          {/* ── Sky-View Factor / Openness ───────────────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M3 12a9 9 0 0118 0M3 12a9 9 0 0018 0M3 12h18M12 3v18" />
                </svg>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                  Sky-View Factor
                </label>
              </div>
              <button
                onClick={() => setSvfEnabled(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${svfEnabled ? 'bg-fuchsia-600' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${svfEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>

            {svfEnabled && (
              <div className="space-y-3 mt-2">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs text-gray-500">Contrast</label>
                    <span className="text-xs font-mono text-fuchsia-400">{svfStrength}</span>
                  </div>
                  <input
                    type="range" min={1} max={10} step={1}
                    value={svfStrength}
                    onChange={e => setSvfStrength(parseInt(e.target.value, 10))}
                    className="w-full accent-fuchsia-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs text-gray-500">Opacity</label>
                    <span className="text-xs font-mono text-fuchsia-400">
                      {Math.round(svfOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range" min={0} max={1} step={0.05}
                    value={svfOpacity}
                    onChange={e => setSvfOpacity(parseFloat(e.target.value))}
                    className="w-full accent-fuchsia-500"
                  />
                </div>
                <div className="text-xs bg-fuchsia-900/20 border border-fuchsia-700/30
                                rounded-lg px-3 py-2 text-fuchsia-300 leading-relaxed">
                  <span className="text-fuchsia-200 font-medium">Magenta</span> = enclosed pits / quarries.
                  <span className="text-cyan-200 font-medium"> Cyan</span> = mounds / spoil heaps.
                  <span className="text-yellow-200 font-medium"> Yellow</span> = scarps &amp; edges.
                </div>
              </div>
            )}
          </section>

          {/* ── Multi-Direction Hillshade ─────────────────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-yellow-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707M12 7a5 5 0 100 10 5 5 0 000-10z" />
                </svg>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                  Multi-Direction Hillshade
                </label>
              </div>
              <button
                onClick={() => setMultiHillshade(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${multiHillshade ? 'bg-yellow-600' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${multiHillshade ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            {multiHillshade && (
              <div className="space-y-2 mt-2">
                <div className="flex justify-between items-center">
                  <label className="text-xs text-gray-500">Intensity</label>
                  <span className="text-xs font-mono text-yellow-400">
                    {Math.round(multiHillshadeOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range" min={0} max={1} step={0.05}
                  value={multiHillshadeOpacity}
                  onChange={e => setMultiHillshadeOpacity(parseFloat(e.target.value))}
                  className="w-full accent-yellow-500"
                />
                <div className="text-xs bg-yellow-900/20 border border-yellow-700/30
                                rounded-lg px-3 py-2 text-yellow-200 leading-relaxed">
                  Blends three sun angles (NW, SW, NE) so quarry edges show up
                  regardless of orientation. Uses global Terrarium DEM (~30 m).
                </div>
              </div>
            )}
          </section>

          {/* ── Contours ─────────────────────────────────────────────────── */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-orange-300 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M3 12c4-8 14-8 18 0M3 16c4-6 14-6 18 0M3 8c4-6 14-6 18 0" />
                </svg>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                  Contours
                </label>
              </div>
              <button
                onClick={() => setContoursEnabled(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${contoursEnabled ? 'bg-orange-500' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${contoursEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            {contoursEnabled && (
              <div className="space-y-2 mt-2">
                <label className="text-xs text-gray-500">Interval (m)</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[5, 10, 20].map(v => (
                    <button key={v}
                      onClick={() => setContourInterval(v)}
                      className={`py-1.5 text-xs rounded-lg border transition-colors
                                 ${contourInterval === v
                                   ? 'bg-orange-600/30 border-orange-500 text-orange-200'
                                   : 'bg-gray-800 border-gray-600 text-gray-400 hover:border-gray-500'}`}
                    >{v} m</button>
                  ))}
                </div>
                <div className="text-xs bg-orange-900/20 border border-orange-700/30
                                rounded-lg px-3 py-2 text-orange-300 leading-relaxed">
                  Iso-elevation lines from the Terrarium DEM. Tight spacing
                  reveals quarry terraces &amp; embankment steps. Visible at
                  zoom 11+.
                </div>
              </div>
            )}
          </section>

          {/* 3D Terrain Toggle */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block">
                  3D Terrain Mode
                </label>
                <p className="text-xs text-gray-500 mt-0.5">
                  Uses Terrarium terrain-RGB tiles
                </p>
              </div>
              <button
                onClick={() => setTerrain3D(t => !t)}
                className={`
                  relative inline-flex h-6 w-11 items-center rounded-full
                  transition-colors duration-200 focus:outline-none
                  ${terrain3D ? 'bg-purple-600' : 'bg-gray-600'}
                `}
              >
                <span
                  className={`
                    inline-block h-4 w-4 transform rounded-full bg-white shadow
                    transition-transform duration-200
                    ${terrain3D ? 'translate-x-6' : 'translate-x-1'}
                  `}
                />
              </button>
            </div>
            {terrain3D && (
              <div className="mt-2 text-xs bg-purple-900/30 border border-purple-700/40 rounded-lg px-3 py-2 text-purple-300">
                Tilt with right-click drag · Rotate with Ctrl+drag
              </div>
            )}
          </section>

          {/* Historic OS Overlay */}
          <section className="pt-3 border-t border-gray-700">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
                Historic OS Overlay
              </label>
              <button
                onClick={() => setOsOverlayEnabled(v => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full
                            transition-colors duration-200 focus:outline-none
                            ${osOverlayEnabled ? 'bg-amber-600' : 'bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow
                                  transition-transform duration-200
                                  ${osOverlayEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>

            {osOverlayEnabled && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Map series</label>
                  <select
                    value={osSeriesId}
                    onChange={e => setOsSeriesId(e.target.value)}
                    className="w-full bg-gray-800 border border-gray-600 rounded-lg
                               text-xs text-gray-200 px-2.5 py-2
                               focus:outline-none focus:border-amber-500
                               appearance-none cursor-pointer"
                  >
                    {NLS_SERIES.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.date})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-gray-600 mt-1">
                    {NLS_SERIES.find(s => s.id === osSeriesId)?.coverage}
                  </p>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs text-gray-500">Opacity</label>
                    <span className="text-xs font-mono text-amber-400">
                      {Math.round(osOverlayOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range" min={0} max={1} step={0.01}
                    value={osOverlayOpacity}
                    onChange={e => setOsOverlayOpacity(parseFloat(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>

                <p className="text-xs text-gray-600">
                  Tiles courtesy of the{' '}
                  <a
                    href="https://maps.nls.uk"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gray-500 hover:text-amber-400 transition-colors"
                  >
                    National Library of Scotland
                  </a>
                </p>
              </div>
            )}
          </section>

          {/* Analysis Tools */}
          <section className="pt-3 border-t border-gray-700">
            <label className="text-xs font-medium text-gray-400 uppercase tracking-wider mb-3 block">
              Analysis Tools
            </label>
            <button
              onClick={() => setElevationProfileMode(v => !v)}
              className={`
                w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium
                border transition-all duration-200
                ${elevationProfileMode
                  ? 'bg-cyan-900/50 border-cyan-600/70 text-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.15)]'
                  : 'bg-gray-800/60 border-gray-600/50 text-gray-300 hover:bg-gray-700/60 hover:text-white hover:border-gray-500'}
              `}
            >
              {/* Cross-section icon */}
              <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M3 20l5.5-9 3.5 5.5 2.5-4L21 20H3z" />
                <line x1="3" y1="20" x2="21" y2="20" strokeWidth={1.5} strokeOpacity={0.4} />
              </svg>
              <span>Elevation Cross-Section</span>
              {elevationProfileMode && (
                <span className="ml-auto text-xs text-cyan-400 font-normal">active</span>
              )}
            </button>
            {elevationProfileMode && (
              <p className="mt-2 text-xs text-gray-500 leading-relaxed pl-1">
                Click two points on the map to draw a profile line and see the elevation graph.
              </p>
            )}
          </section>

          {/* Share link */}
          {onCopyLink && (
            <section className="pt-3 border-t border-gray-700">
              <button
                onClick={onCopyLink}
                className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium
                           rounded-lg border border-gray-600 text-gray-300
                           hover:border-blue-500/60 hover:text-blue-300 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                Copy share link
              </button>
              <p className="text-xs text-gray-600 mt-1.5 leading-relaxed">
                Encodes view, layers &amp; settings into the URL.
              </p>
            </section>
          )}

          {/* Data sources info */}
          <section className="pt-2 border-t border-gray-700">
            <p className="text-xs text-gray-500 leading-relaxed">
              <span className="text-gray-400 font-medium">LiDAR data:</span> Environment Agency
              Composite 1m resolution WMS. Coverage varies by region.
            </p>
          </section>
        </div>
      )}
    </div>
  )
}
