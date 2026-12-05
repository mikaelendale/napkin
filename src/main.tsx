import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'
import App from './App.tsx'

// Dev pages: /?dev=board shows the board viewer on a sample circuit.
const DevBoardPage = lazy(() => import('./board/DevBoardPage.tsx'))
const dev = new URLSearchParams(location.search).get('dev')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      {dev === 'board' ? (
        <Suspense>
          <DevBoardPage />
        </Suspense>
      ) : (
        <App />
      )}
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
