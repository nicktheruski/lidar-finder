import { useEffect } from 'react'

/**
 * Global keyboard shortcuts for the LiDAR viewer.
 *
 * Shortcuts are suppressed when an <input>, <textarea>, or <select> has focus
 * so they don't interfere with search or waypoint naming.
 *
 *  Space          — toggle 3D terrain
 *  ← / →          — rotate sun azimuth −5° / +5°
 *  Shift + ← / →  — fine-tune azimuth −1° / +1°
 *  1–9            — fly to tour waypoint #1–9
 */
export function useKeyboardShortcuts({
  setTerrain3D,
  setSunAzimuth,
  waypoints,
  setFlyToTarget,
}) {
  useEffect(() => {
    const onKeyDown = (e) => {
      // Never fire inside text inputs
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      switch (e.key) {
        case ' ':
          e.preventDefault()
          setTerrain3D(t => !t)
          break

        case 'ArrowLeft':
          e.preventDefault()
          setSunAzimuth(a => (a - (e.shiftKey ? 1 : 5) + 360) % 360)
          break

        case 'ArrowRight':
          e.preventDefault()
          setSunAzimuth(a => (a + (e.shiftKey ? 1 : 5)) % 360)
          break

        default: {
          // 1–9 → fly to that waypoint (zero-indexed)
          const n = parseInt(e.key, 10)
          if (n >= 1 && n <= 9) {
            const wp = waypoints[n - 1]
            if (wp) {
              setFlyToTarget({
                center:    wp.center,
                zoom:      wp.zoom,
                bearing:   wp.bearing,
                pitch:     wp.pitch,
                duration:  2500,
                essential: true,
              })
            }
          }
          break
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setTerrain3D, setSunAzimuth, waypoints, setFlyToTarget])
}
