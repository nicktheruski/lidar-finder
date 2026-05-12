import { useState } from 'react'
import { BASEMAPS } from '../lib/basemaps'

export default function BasemapSelector({ basemap, setBasemap }) {
  const [open, setOpen] = useState(false)
  const current = BASEMAPS.find(b => b.id === basemap) ?? BASEMAPS[0]

  return (
    <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30">
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg
                   bg-gray-900/85 border border-white/15 backdrop-blur-sm shadow-lg
                   text-xs text-white/80 hover:text-white hover:bg-gray-800/90 transition-colors"
        title="Change comparison basemap"
      >
        <svg className="w-3.5 h-3.5 text-blue-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </svg>
        <span>{current.label}</span>
        <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
             fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 w-72
                        bg-gray-900/97 border border-gray-700 rounded-xl shadow-2xl backdrop-blur-sm overflow-hidden">
          {BASEMAPS.map(b => (
            <button key={b.id}
              onClick={() => { setBasemap(b.id); setOpen(false) }}
              className={`w-full text-left px-3 py-2.5 flex items-start gap-2 transition-colors
                         ${b.id === basemap ? 'bg-blue-900/30' : 'hover:bg-gray-800/60'}`}
            >
              <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0
                              ${b.id === basemap ? 'bg-blue-400' : 'bg-gray-600'}`} />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-white">{b.label}</div>
                <div className="text-xs text-gray-500 mt-0.5 leading-snug">{b.desc}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
