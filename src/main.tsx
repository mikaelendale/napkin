import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'
import App from './App.tsx'

// Dev pages: /?dev=board shows the board viewer on a sample circuit.
const DevBoardPage = lazy(() => import('./board/DevBoardPage.tsx'))
const DevOverlayPage = lazy(() => import('./components/DevOverlayPage.tsx')) // /?dev=overlay
const dev = new URLSearchParams(location.search).get('dev')
const ScorecardPage = lazy(() => import('./pages/Scorecard.tsx')) // /scorecard
const page = location.pathname.replace(/\/+$/, '') === '/scorecard' ? 'scorecard' : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      {dev === 'board' ? (
        <Suspense>
          <DevBoardPage />
        </Suspense>
      ) : dev === 'overlay' ? (
        <Suspense>
          <DevOverlayPage />
        </Suspense>
      ) : page === 'scorecard' ? (
        <Suspense>
          <ScorecardPage />
        </Suspense>
      ) : (
        <App />
      )}
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
