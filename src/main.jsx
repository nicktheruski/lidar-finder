import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// MapLibre GL CSS must be imported before any component CSS
import 'maplibre-gl/dist/maplibre-gl.css'

import './index.css'
import App from './App.jsx'

// Register custom MapLibre tile protocols before any maps mount
import { registerLrmProtocol } from './lib/lrm.js'
import { registerSvfProtocol } from './lib/svf.js'
registerLrmProtocol()
registerSvfProtocol()

// Register the service worker for offline tile caching
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/sw.js')
    .catch(err => console.warn('Service worker registration failed:', err))
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
