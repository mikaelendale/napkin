import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'

// Dev pages: /?dev=board shows the board viewer on a sample circuit.
const DevBoardPage = lazy(() => import('./board/DevBoardPage.tsx'))
const DevOverlayPage = lazy(() => import('./components/DevOverlayPage.tsx')) // /?dev=overlay
const LookPage = lazy(() => import('./pages/Look.tsx')) // /?dev=look&stage=draw|understand|board
const LandingPage = lazy(() => import('./pages/Landing.tsx')) // / (and /?dev=landing)
const App = lazy(() => import('./App.tsx')) // /app
const dev = new URLSearchParams(location.search).get('dev')
const ScorecardPage = lazy(() => import('./pages/Scorecard.tsx')) // /scorecard
const path = location.pathname.replace(/\/+$/, '')
const page = path === '/scorecard' ? 'scorecard' : path === '/app' ? 'app' : 'landing'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      {dev === 'board' ? (
        <Suspense>
          <DevBoardPage />
        </Suspense>
      ) : dev === 'look' ? (
        <Suspense>
          <LookPage />
        </Suspense>
      ) : dev === 'overlay' ? (
        <Suspense>
          <DevOverlayPage />
        </Suspense>
      ) : page === 'scorecard' ? (
        <Suspense>
          <ScorecardPage />
        </Suspense>
      ) : page === 'app' ? (
        <Suspense>
          <App />
        </Suspense>
      ) : (
        <Suspense>
          <LandingPage />
        </Suspense>
      )}
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
