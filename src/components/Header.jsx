/**
 * Thin top bar showing the app title and current mode badges.
 */
import { DATASETS } from './YearTimeline'

export default function Header({ lidarLayer, lidarDataset, terrain3D }) {
  const ds = DATASETS.find(d => d.id === lidarDataset)
  return (
    <div className="absolute top-0 left-0 right-0 z-20 h-12 bg-gray-900/90 backdrop-blur-sm border-b border-gray-700 flex items-center px-4 gap-3">
      {/* Logo / title */}
      <div className="flex items-center gap-2">
        <svg className="w-6 h-6 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </svg>
        <span className="font-semibold text-white tracking-wide text-sm">
          UK LiDAR Viewer
        </span>
      </div>

      <div className="h-4 w-px bg-gray-600" />

      {/* Left map label */}
      <span className="text-xs text-gray-400">
        <span className="text-blue-300 font-medium">Left:</span> Satellite
      </span>

      <div className="h-4 w-px bg-gray-600" />

      {/* Right map label */}
      <span className="text-xs text-gray-400">
        <span className="text-green-300 font-medium">Right:</span>{' '}
        LiDAR {lidarLayer.toUpperCase()}
      </span>

      {ds && ds.id !== 'composite' && (
        <>
          <div className="h-4 w-px bg-gray-600" />
          <span className="text-xs bg-amber-900/60 text-amber-300 px-2 py-0.5 rounded-full">
            {ds.label} archive
          </span>
        </>
      )}

      {terrain3D && (
        <>
          <div className="h-4 w-px bg-gray-600" />
          <span className="text-xs bg-purple-600/70 text-purple-200 px-2 py-0.5 rounded-full">
            3D Terrain
          </span>
        </>
      )}

      {/* Data attribution */}
      <div className="ml-auto text-xs text-gray-500">
        © Environment Agency · © ESRI · © MapLibre
      </div>
    </div>
  )
}
