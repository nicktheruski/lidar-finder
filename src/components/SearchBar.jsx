import { useState, useRef, useCallback } from 'react'

// ---------------------------------------------------------------------------
// OS National Grid Reference → WGS84
// ---------------------------------------------------------------------------

/**
 * Parse an OS National Grid Reference to OSGB36 easting/northing.
 * Accepts: 'SK1234', 'SK 123 456', 'SK123456', 'TQ 123456 789012', etc.
 */
function parseGridRef(raw) {
  const clean = raw.replace(/\s+/g, '').toUpperCase()
  // Two letters then an even number of digits (2–10 per part)
  const match = clean.match(/^([A-HJ-Z]{2})(\d{2,12})$/)
  if (!match) return null

  const [, letters, digits] = match
  if (digits.length % 2 !== 0) return null

  const half = digits.length / 2
  let e = parseInt(digits.slice(0, half), 10)
  let n = parseInt(digits.slice(half),    10)

  // Scale to 1 m precision
  const mul = Math.pow(10, 5 - half)
  e *= mul
  n *= mul

  // Decode the 100 km letter-pair to absolute E/N
  let l1 = letters.charCodeAt(0) - 65
  let l2 = letters.charCodeAt(1) - 65
  if (l1 > 7) l1-- // skip 'I'
  if (l2 > 7) l2--

  const e100 = ((l1 - 2) % 5) * 5 + (l2 % 5)
  const n100 = (19 - Math.floor(l1 / 5) * 5) - Math.floor(l2 / 5)

  if (e100 < 0 || e100 > 7 || n100 < 0 || n100 > 12) return null

  return { easting: e100 * 100000 + e, northing: n100 * 100000 + n }
}

/**
 * Convert OSGB36 easting/northing → WGS84 lat/lng.
 * Uses the Ordnance Survey recommended 7-parameter Helmert transformation.
 * Accuracy: ~5 m across Great Britain.
 */
function osgb36ToWgs84(E, N) {
  // ── Airy 1830 ellipsoid parameters ──
  const a = 6377563.396, b = 6356256.909
  const F0 = 0.9996012717
  const φ0 = 49 * Math.PI / 180, λ0 = -2 * Math.PI / 180
  const N0 = -100000, E0 = 400000
  const e2 = 1 - (b * b) / (a * a)
  const nv = (a - b) / (a + b), n2 = nv * nv, n3 = nv * nv * nv

  // Meridional arc
  function M(φ) {
    return b * F0 * (
      (1 + nv + 1.25 * n2 + 1.25 * n3) * (φ - φ0)
      - (3 * nv + 3 * n2 + 2.625 * n3) * Math.sin(φ - φ0) * Math.cos(φ + φ0)
      + (1.875 * n2 + 1.875 * n3)      * Math.sin(2 * (φ - φ0)) * Math.cos(2 * (φ + φ0))
      - (35 / 24) * n3                 * Math.sin(3 * (φ - φ0)) * Math.cos(3 * (φ + φ0))
    )
  }

  // Iterative latitude from northing
  let φ = φ0
  let dN = N - N0
  let Mv = M(φ)
  while (Math.abs(dN - Mv) > 1e-6) {
    φ += (dN - Mv) / (a * F0)
    Mv = M(φ)
  }

  const sinφ = Math.sin(φ), cosφ = Math.cos(φ), tanφ = Math.tan(φ)
  const t2 = tanφ * tanφ, t4 = t2 * t2
  const ν  = a * F0 / Math.sqrt(1 - e2 * sinφ * sinφ)
  const ρ  = a * F0 * (1 - e2) / Math.pow(1 - e2 * sinφ * sinφ, 1.5)
  const η2 = ν / ρ - 1
  const dE = E - E0

  const φ_OSGB = φ
    - (tanφ / (2 * ρ * ν))                                           * dE * dE
    + (tanφ / (24 * ρ * ν * ν * ν)) * (5 + 3 * t2 + η2 - 9 * t2 * η2) * Math.pow(dE, 4)
    - (tanφ / (720 * ρ * Math.pow(ν, 5))) * (61 + 90 * t2 + 45 * t4)  * Math.pow(dE, 6)

  const sec = 1 / cosφ
  const λ_OSGB = λ0
    + (sec / ν)                                                        * dE
    - (sec / (6 * ν * ν * ν))         * (ν / ρ + 2 * t2)              * Math.pow(dE, 3)
    + (sec / (120 * Math.pow(ν, 5)))   * (5 + 28 * t2 + 24 * t4)      * Math.pow(dE, 5)
    - (sec / (5040 * Math.pow(ν, 7)))  * (61 + 662 * t2 + 1320 * t4 + 720 * t2 * t2 * t2) * Math.pow(dE, 7)

  // ── Helmert transformation: OSGB36 → WGS84 (~5 m accuracy) ──
  const tx = 446.448, ty = -125.157, tz = 542.060           // metres
  const rx = (0.1502 / 3600) * Math.PI / 180                // radians
  const ry = (0.2470 / 3600) * Math.PI / 180
  const rz = (0.8421 / 3600) * Math.PI / 180
  const s  = 1 + (-20.4894 / 1e6)

  const aA = 6377563.396, bA = 6356256.909
  const e2A = 1 - (bA * bA) / (aA * aA)
  const sinφA = Math.sin(φ_OSGB)
  const νA = aA / Math.sqrt(1 - e2A * sinφA * sinφA)

  const X1 = νA * Math.cos(φ_OSGB) * Math.cos(λ_OSGB)
  const Y1 = νA * Math.cos(φ_OSGB) * Math.sin(λ_OSGB)
  const Z1 = νA * (1 - e2A) * Math.sin(φ_OSGB)

  const X2 = tx + s * X1 - rz * Y1 + ry * Z1
  const Y2 = ty + rz * X1 + s * Y1 - rx * Z1
  const Z2 = tz - ry * X1 + rx * Y1 + s * Z1

  // Cartesian → geodetic (WGS84 ellipsoid)
  const aW = 6378137.0, bW = 6356752.3142
  const e2W = 1 - (bW * bW) / (aW * aW)
  const p = Math.sqrt(X2 * X2 + Y2 * Y2)

  let φW = Math.atan2(Z2, p * (1 - e2W))
  let prev
  do {
    prev = φW
    const νW = aW / Math.sqrt(1 - e2W * Math.sin(φW) * Math.sin(φW))
    φW = Math.atan2(Z2 + e2W * νW * Math.sin(φW), p)
  } while (Math.abs(φW - prev) > 1e-12)

  const λW = Math.atan2(Y2, X2)
  return { lat: φW * 180 / Math.PI, lng: λW * 180 / Math.PI }
}

// ---------------------------------------------------------------------------
// Coordinate string parser (decimal degrees)
// ---------------------------------------------------------------------------

/**
 * Try to parse the input as decimal-degree coordinates.
 * Handles: "54.456, -3.085"  |  "54.456 -3.085"  |  "-3.085, 54.456"
 * Returns { lat, lng } if both values look like valid UK coordinates, else null.
 */
function parseCoordinates(raw) {
  const nums = raw.match(/-?\d+(?:\.\d+)?/g)
  if (!nums || nums.length < 2) return null

  const a = parseFloat(nums[0])
  const b = parseFloat(nums[1])

  // UK bounding box: lat 49–61, lng -9 to 2
  const isUKLat = (v) => v >= 49 && v <= 62
  const isUKLng = (v) => v >= -10 && v <= 3

  if (isUKLat(a) && isUKLng(b)) return { lat: a, lng: b }
  if (isUKLat(b) && isUKLng(a)) return { lat: b, lng: a }

  // Fallback: assume lat, lng if both are in valid geographic range
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lng: b }
  return null
}

// ---------------------------------------------------------------------------
// Nominatim geocoder (free, no API key)
// ---------------------------------------------------------------------------

async function geocodePlaceName(query) {
  const params = new URLSearchParams({
    q:             query,
    format:        'json',
    limit:         '5',
    countrycodes:  'gb',
    addressdetails: '1',
  })
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?${params}`,
    { headers: { 'Accept-Language': 'en' } }
  )
  if (!res.ok) throw new Error(`Nominatim ${res.status}`)
  const data = await res.json()
  return data.map(item => ({
    lat:         parseFloat(item.lat),
    lng:         parseFloat(item.lon),
    displayName: item.display_name,
    type:        item.type,
  }))
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * SearchBar — floats over the top-left of the map.
 *
 * Search priority:
 *  1. OS National Grid Reference  (e.g. SK123456, TQ 23 14)
 *  2. Decimal-degree coordinates  (e.g. 54.456, -3.085)
 *  3. Place name via Nominatim    (e.g. "Lake District", "Scafell Pike")
 *
 * Calls onResult({ lat, lng }) when the user selects a result.
 */
export default function SearchBar({ onResult }) {
  const [query,       setQuery]       = useState('')
  const [results,     setResults]     = useState([])
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState(null)
  const [showResults, setShowResults] = useState(false)

  const inputRef    = useRef(null)
  const debounceRef = useRef(null)

  const runSearch = useCallback(async (value) => {
    const trimmed = value.trim()
    if (!trimmed) { setResults([]); setShowResults(false); return }

    setLoading(true)
    setError(null)

    try {
      // ── 1. OS Grid Reference ──
      const grid = parseGridRef(trimmed)
      if (grid) {
        const { lat, lng } = osgb36ToWgs84(grid.easting, grid.northing)
        setResults([{ lat, lng, displayName: trimmed.toUpperCase(), type: 'grid_ref' }])
        setShowResults(true)
        return
      }

      // ── 2. Decimal coordinates ──
      const coords = parseCoordinates(trimmed)
      if (coords) {
        setResults([{
          ...coords,
          displayName: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
          type: 'coordinates',
        }])
        setShowResults(true)
        return
      }

      // ── 3. Place name (Nominatim) ──
      const places = await geocodePlaceName(trimmed)
      setResults(places.length ? places : [])
      setShowResults(true)
      if (!places.length) setError('No results found.')
    } catch {
      setError('Search failed — check your connection.')
    } finally {
      setLoading(false)
    }
  }, [])

  const handleChange = (e) => {
    const val = e.target.value
    setQuery(val)
    setError(null)
    clearTimeout(debounceRef.current)
    // Immediate parse for grid refs / coords; debounce place name API calls
    debounceRef.current = setTimeout(() => runSearch(val), 350)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') { clearTimeout(debounceRef.current); runSearch(query) }
    if (e.key === 'Escape') { setShowResults(false) }
  }

  const handleSelect = (r) => {
    setQuery(r.displayName.split(',')[0].trim())
    setShowResults(false)
    onResult({ lat: r.lat, lng: r.lng })
  }

  const handleClear = () => {
    setQuery('')
    setResults([])
    setShowResults(false)
    setError(null)
    inputRef.current?.focus()
  }

  // Icon per result type
  const typeIcon = (type) => {
    if (type === 'grid_ref')    return '◎'
    if (type === 'coordinates') return '⊕'
    return '●'
  }

  return (
    <div className="absolute top-16 left-3 z-20 w-72">
      {/* ── Input ── */}
      <div className="relative">
        {/* Search / spinner icon */}
        <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
          {loading ? (
            <svg className="w-4 h-4 text-blue-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10"
                      stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => results.length > 0 && setShowResults(true)}
          onBlur={() => setTimeout(() => setShowResults(false), 150)}
          placeholder="Place, grid ref or coords..."
          className="w-full pl-9 pr-8 py-2.5 rounded-xl text-sm text-white placeholder-gray-500
                     bg-gray-900/95 border border-gray-700 backdrop-blur-sm shadow-2xl
                     focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          autoComplete="off"
          spellCheck="false"
        />

        {/* Clear button */}
        {query && (
          <button
            onMouseDown={e => e.preventDefault()}
            onClick={handleClear}
            className="absolute inset-y-0 right-2.5 flex items-center text-gray-500 hover:text-gray-300 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5}
                    d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* ── Results dropdown ── */}
      {showResults && results.length > 0 && (
        <div className="mt-1 bg-gray-900/98 border border-gray-700 rounded-xl shadow-2xl overflow-hidden backdrop-blur-sm">
          {results.map((r, i) => (
            <button
              key={i}
              onMouseDown={e => e.preventDefault()}
              onClick={() => handleSelect(r)}
              className="w-full text-left px-3 py-2.5 hover:bg-gray-700/60 transition-colors
                         border-b border-gray-800/60 last:border-0 flex items-start gap-2.5"
            >
              <span className="text-gray-500 text-xs mt-0.5 font-mono shrink-0 w-3">
                {typeIcon(r.type)}
              </span>
              <div className="min-w-0">
                <div className="text-sm text-white leading-snug truncate">
                  {r.displayName.split(',')[0].trim()}
                </div>
                <div className="text-xs text-gray-500 mt-0.5 truncate">
                  {r.type === 'grid_ref' || r.type === 'coordinates'
                    ? `${r.lat.toFixed(5)}°N  ${r.lng.toFixed(5)}°E`
                    : r.displayName.split(',').slice(1, 3).join(',').trim()
                  }
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* ── Error message ── */}
      {error && !showResults && (
        <div className="mt-1 px-3 py-2 bg-red-900/50 border border-red-700/60 rounded-lg text-xs text-red-300">
          {error}
        </div>
      )}

      {/* ── Hint (shown when empty) ── */}
      {!query && (
        <div className="mt-1.5 text-xs text-gray-600 px-1 leading-relaxed">
          Try: <span className="text-gray-500">Lake District</span>
          {' · '}<span className="text-gray-500">SK123456</span>
          {' · '}<span className="text-gray-500">54.456, -3.085</span>
        </div>
      )}
    </div>
  )
}
