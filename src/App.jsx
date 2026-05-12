import { useState, useCallback, useEffect, useRef } from 'react'
import MapContainer from './components/MapContainer'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import SearchBar from './components/SearchBar'
import YearTimeline from './components/YearTimeline'
import TourPanel from './components/TourPanel'
import ElevationProfile from './components/ElevationProfile'
import FindsPanel from './components/FindsPanel'
import BasemapSelector from './components/BasemapSelector'
import { DATASETS } from './components/YearTimeline'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { sampleElevationProfile } from './lib/elevation'
import { loadFinds, saveFinds } from './lib/finds'
import { readUrlState, writeUrlState, copyShareLink } from './lib/urlState'

const initial = readUrlState() ?? {}

export default function App() {
  const [lidarLayer,            setLidarLayer]            = useState(initial.lidarLayer            ?? 'dtm')
  const [lidarDataset,          setLidarDataset]          = useState(initial.lidarDataset          ?? 'composite')
  const [hillshadeExaggeration, setHillshadeExaggeration] = useState(1.0)
  const [terrain3D,             setTerrain3D]             = useState(initial.terrain3D             ?? false)
  const [lidarOpacity,          setLidarOpacity]          = useState(0.85)
  const [searchTarget,          setSearchTarget]          = useState(null)
  const [viewportCenter,        setViewportCenter]        = useState(
    initial.view ? { lat: initial.view.lat, lng: initial.view.lng } : { lat: 54.45, lng: -3.1 }
  )

  const [sunAzimuth, setSunAzimuth] = useState(initial.sunAzimuth ?? 315)

  const [slopeOverlay, setSlopeOverlay] = useState(initial.slopeOverlay ?? false)
  const [slopeOpacity, setSlopeOpacity] = useState(initial.slopeOpacity ?? 0.7)

  const [lrmEnabled, setLrmEnabled] = useState(initial.lrmEnabled ?? false)
  const [lrmRadius,  setLrmRadius]  = useState(initial.lrmRadius  ?? 50)
  const [lrmOpacity, setLrmOpacity] = useState(initial.lrmOpacity ?? 0.85)

  const [svfEnabled,  setSvfEnabled]  = useState(initial.svfEnabled  ?? false)
  const [svfStrength, setSvfStrength] = useState(initial.svfStrength ?? 5)
  const [svfOpacity,  setSvfOpacity]  = useState(initial.svfOpacity  ?? 0.8)

  const [multiHillshade,        setMultiHillshade]        = useState(initial.multiHillshade        ?? false)
  const [multiHillshadeOpacity, setMultiHillshadeOpacity] = useState(initial.multiHillshadeOpacity ?? 0.6)

  const [contoursEnabled, setContoursEnabled] = useState(initial.contoursEnabled ?? false)
  const [contourInterval, setContourInterval] = useState(initial.contourInterval ?? 10)

  const [basemap, setBasemap] = useState(initial.basemap ?? 'esri-imagery')

  const [osOverlayEnabled, setOsOverlayEnabled] = useState(initial.osOverlayEnabled ?? false)
  const [osSeriesId,       setOsSeriesId]       = useState(initial.osSeriesId       ?? 'os6inch2nd')
  const [osOverlayOpacity, setOsOverlayOpacity] = useState(initial.osOverlayOpacity ?? 0.7)

  const [waypoints, setWaypoints] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lidar-tour-waypoints') ?? '[]') }
    catch { return [] }
  })

  const [currentMapView, setCurrentMapView] = useState({
    lat: initial.view?.lat ?? 54.45,
    lng: initial.view?.lng ?? -3.1,
    zoom: initial.view?.zoom ?? 11,
    bearing: initial.view?.bearing ?? 0,
    pitch: initial.view?.pitch ?? 0,
  })

  const [flyToTarget, setFlyToTarget] = useState(
    initial.view ? {
      center:    [initial.view.lng, initial.view.lat],
      zoom:      initial.view.zoom,
      bearing:   initial.view.bearing,
      pitch:     initial.view.pitch,
      duration:  0,
      essential: true,
    } : null
  )

  const [elevationProfileMode, setElevationProfileMode] = useState(false)
  const [profileLine,          setProfileLine]          = useState(null)
  const [profileData,          setProfileData]          = useState(null)
  const [profileLoading,       setProfileLoading]       = useState(false)

  // Finds (marked features) — persisted to localStorage
  const [finds,           setFinds]           = useState(() => loadFinds())
  const [findsCollapsed,  setFindsCollapsed]  = useState(false)
  const [drawMode,        setDrawMode]        = useState(null)         // null | 'point' | 'polygon'
  const [drawingPolygon,  setDrawingPolygon]  = useState(null)         // [[lng,lat], ...] | null

  const [cursorReadout, setCursorReadout] = useState(null)
  const [shareCopied,   setShareCopied]   = useState(false)

  // Persist finds whenever they change
  useEffect(() => { saveFinds(finds) }, [finds])

  // Sync URL hash with state (debounced)
  const urlWriteTimer = useRef(null)
  useEffect(() => {
    clearTimeout(urlWriteTimer.current)
    urlWriteTimer.current = setTimeout(() => {
      writeUrlState({
        view: currentMapView,
        lidarLayer, lidarDataset,
        sunAzimuth,
        lrmEnabled, lrmRadius, lrmOpacity,
        svfEnabled, svfStrength, svfOpacity,
        slopeOverlay, slopeOpacity,
        osOverlayEnabled, osSeriesId, osOverlayOpacity,
        multiHillshade, multiHillshadeOpacity,
        contoursEnabled, contourInterval,
        basemap, terrain3D,
      })
    }, 250)
    return () => clearTimeout(urlWriteTimer.current)
  }, [
    currentMapView, lidarLayer, lidarDataset, sunAzimuth,
    lrmEnabled, lrmRadius, lrmOpacity,
    svfEnabled, svfStrength, svfOpacity,
    slopeOverlay, slopeOpacity,
    osOverlayEnabled, osSeriesId, osOverlayOpacity,
    multiHillshade, multiHillshadeOpacity,
    contoursEnabled, contourInterval,
    basemap, terrain3D,
  ])

  // Clear profile state whenever mode is turned off
  useEffect(() => {
    if (!elevationProfileMode) {
      setProfileLine(null)
      setProfileData(null)
      setProfileLoading(false)
    }
  }, [elevationProfileMode])

  // Drawing and elevation-profile modes are mutually exclusive
  useEffect(() => { if (drawMode) setElevationProfileMode(false) }, [drawMode])
  useEffect(() => { if (elevationProfileMode) { setDrawMode(null); setDrawingPolygon(null) } }, [elevationProfileMode])

  const handleProfileClick = useCallback(async (lngLat) => {
    setProfileData(null)
    if (!profileLine?.start || profileLine.end) {
      setProfileLine({ start: lngLat, end: null })
    } else {
      const line = { start: profileLine.start, end: lngLat }
      setProfileLine(line)
      setProfileLoading(true)
      try {
        const ds  = DATASETS.find(d => d.id === lidarDataset) ?? DATASETS[0]
        const cfg = (lidarLayer === 'dsm' && ds.dsm) ? ds.dsm : ds.dtm
        const data = await sampleElevationProfile(line.start, line.end, {
          endpoint: cfg.endpoint,
          layer:    cfg.elevationLayer,
        })
        setProfileData(data)
      } catch (err) {
        console.error('Elevation sampling failed', err)
      } finally {
        setProfileLoading(false)
      }
    }
  }, [profileLine, lidarLayer, lidarDataset])

  const handleProfileClose = useCallback(() => {
    setElevationProfileMode(false)
  }, [])

  // Drawing handlers
  const handleDrawClick = useCallback((lngLat) => {
    if (drawMode === 'point') {
      const newFind = {
        id:        Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type:      'point',
        coords:    lngLat,
        name:      `Find #${finds.length + 1}`,
        notes:     '',
        color:     '#f43f5e',
        createdAt: new Date().toISOString(),
        volume:    null,
      }
      setFinds(f => [...f, newFind])
      setDrawMode(null)
    } else if (drawMode === 'polygon') {
      setDrawingPolygon(prev => prev ? [...prev, lngLat] : [lngLat])
    }
  }, [drawMode, finds.length])

  const handleDrawDouble = useCallback(() => {
    if (drawMode === 'polygon' && drawingPolygon && drawingPolygon.length >= 3) {
      const newFind = {
        id:        Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type:      'polygon',
        coords:    drawingPolygon,
        name:      `Find #${finds.length + 1}`,
        notes:     '',
        color:     '#f43f5e',
        createdAt: new Date().toISOString(),
        volume:    null,
      }
      setFinds(f => [...f, newFind])
      setDrawingPolygon(null)
      setDrawMode(null)
    }
  }, [drawMode, drawingPolygon, finds.length])

  const handleViewportChange = useCallback((view) => {
    setViewportCenter({ lat: view.lat, lng: view.lng })
    setCurrentMapView(view)
  }, [])

  const handleCopyLink = useCallback(async () => {
    const ok = await copyShareLink()
    if (ok) {
      setShareCopied(true)
      setTimeout(() => setShareCopied(false), 1800)
    }
  }, [])

  useKeyboardShortcuts({ setTerrain3D, setSunAzimuth, waypoints, setFlyToTarget })

  return (
    <div className="relative w-full h-full bg-gray-950 text-white overflow-hidden">
      <Header lidarLayer={lidarLayer} lidarDataset={lidarDataset} terrain3D={terrain3D} />

      <div className="absolute inset-0 pt-12">
        <MapContainer
          lidarLayer={lidarLayer}
          lidarDataset={lidarDataset}
          hillshadeExaggeration={hillshadeExaggeration}
          terrain3D={terrain3D}
          lidarOpacity={lidarOpacity}
          searchTarget={searchTarget}
          onViewportChange={handleViewportChange}
          onCursorMove={setCursorReadout}
          osOverlayEnabled={osOverlayEnabled}
          osSeriesId={osSeriesId}
          osOverlayOpacity={osOverlayOpacity}
          sunAzimuth={sunAzimuth}
          slopeOverlay={slopeOverlay}
          slopeOpacity={slopeOpacity}
          lrmEnabled={lrmEnabled}
          lrmRadius={lrmRadius}
          lrmOpacity={lrmOpacity}
          svfEnabled={svfEnabled}
          svfStrength={svfStrength}
          svfOpacity={svfOpacity}
          multiHillshade={multiHillshade}
          multiHillshadeOpacity={multiHillshadeOpacity}
          contoursEnabled={contoursEnabled}
          contourInterval={contourInterval}
          basemap={basemap}
          flyToTarget={flyToTarget}
          elevationProfileMode={elevationProfileMode}
          profileLine={profileLine}
          onProfileClick={handleProfileClick}
          finds={finds}
          drawMode={drawMode}
          drawingPolygon={drawingPolygon}
          onDrawClick={handleDrawClick}
          onDrawDouble={handleDrawDouble}
        />

        {elevationProfileMode && !profileData && !profileLoading && (
          <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-20 px-4 py-2
                          bg-gray-900/90 border border-cyan-700/70 rounded-full
                          text-sm text-cyan-300 pointer-events-none backdrop-blur-sm shadow-lg
                          whitespace-nowrap">
            {!profileLine?.start
              ? '⊕ Click the map to place start point A'
              : '⊕ Click the map to place end point B'}
          </div>
        )}

        {(elevationProfileMode || profileData || profileLoading) && (
          <ElevationProfile
            data={profileData}
            isLoading={profileLoading}
            profileLine={profileLine}
            onClose={handleProfileClose}
          />
        )}

        <YearTimeline
          lidarLayer={lidarLayer}
          lidarDataset={lidarDataset}
          setLidarDataset={setLidarDataset}
          viewportCenter={viewportCenter}
        />
      </div>

      <SearchBar onResult={setSearchTarget} />

      <BasemapSelector basemap={basemap} setBasemap={setBasemap} />

      <FindsPanel
        finds={finds}
        setFinds={setFinds}
        drawMode={drawMode}
        setDrawMode={setDrawMode}
        drawingPolygon={drawingPolygon}
        setDrawingPolygon={setDrawingPolygon}
        setFlyToTarget={setFlyToTarget}
        lidarLayer={lidarLayer}
        lidarDataset={lidarDataset}
        collapsed={findsCollapsed}
        setCollapsed={setFindsCollapsed}
      />

      <TourPanel
        waypoints={waypoints}
        setWaypoints={setWaypoints}
        currentMapView={currentMapView}
        setFlyToTarget={setFlyToTarget}
      />

      <Sidebar
        lidarLayer={lidarLayer}
        setLidarLayer={setLidarLayer}
        hillshadeExaggeration={hillshadeExaggeration}
        setHillshadeExaggeration={setHillshadeExaggeration}
        terrain3D={terrain3D}
        setTerrain3D={setTerrain3D}
        lidarOpacity={lidarOpacity}
        setLidarOpacity={setLidarOpacity}
        osOverlayEnabled={osOverlayEnabled}
        setOsOverlayEnabled={setOsOverlayEnabled}
        osSeriesId={osSeriesId}
        setOsSeriesId={setOsSeriesId}
        osOverlayOpacity={osOverlayOpacity}
        setOsOverlayOpacity={setOsOverlayOpacity}
        sunAzimuth={sunAzimuth}
        setSunAzimuth={setSunAzimuth}
        slopeOverlay={slopeOverlay}
        setSlopeOverlay={setSlopeOverlay}
        slopeOpacity={slopeOpacity}
        setSlopeOpacity={setSlopeOpacity}
        lrmEnabled={lrmEnabled}
        setLrmEnabled={setLrmEnabled}
        lrmRadius={lrmRadius}
        setLrmRadius={setLrmRadius}
        lrmOpacity={lrmOpacity}
        setLrmOpacity={setLrmOpacity}
        svfEnabled={svfEnabled}
        setSvfEnabled={setSvfEnabled}
        svfStrength={svfStrength}
        setSvfStrength={setSvfStrength}
        svfOpacity={svfOpacity}
        setSvfOpacity={setSvfOpacity}
        multiHillshade={multiHillshade}
        setMultiHillshade={setMultiHillshade}
        multiHillshadeOpacity={multiHillshadeOpacity}
        setMultiHillshadeOpacity={setMultiHillshadeOpacity}
        contoursEnabled={contoursEnabled}
        setContoursEnabled={setContoursEnabled}
        contourInterval={contourInterval}
        setContourInterval={setContourInterval}
        elevationProfileMode={elevationProfileMode}
        setElevationProfileMode={setElevationProfileMode}
        onCopyLink={handleCopyLink}
      />

      {/* Share-link "copied!" toast */}
      {shareCopied && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2
                        bg-blue-900/90 border border-blue-500/60 rounded-lg text-sm text-blue-200
                        backdrop-blur-sm shadow-lg pointer-events-none">
          Link copied to clipboard
        </div>
      )}
    </div>
  )
}
