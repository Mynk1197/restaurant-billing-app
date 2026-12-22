import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startSyncManager } from './db/sync'

startSyncManager()

// Palette preview for local development only. import.meta.env.DEV is false
// in production builds, so this (and its import) is dropped from them.
const DevPalettePicker = import.meta.env.DEV ? lazy(() => import('./dev/DevPalettePicker')) : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {DevPalettePicker && (
      <Suspense fallback={null}>
        <DevPalettePicker />
      </Suspense>
    )}
  </StrictMode>,
)
