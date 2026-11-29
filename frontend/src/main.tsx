import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import './index.css'
import './lib/boardStyle'
import { AppShell, SECTIONS } from '@/components/AppShell'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ComingSoon } from '@/pages/ComingSoon'
import { EndgamesPage } from '@/pages/Endgames'
import { ExplorePage } from '@/pages/Explore'
import { OpeningsPage } from '@/pages/Openings'
import { ReviewPage } from '@/pages/Review'
import { TacticsPage } from '@/pages/Tactics'

const soon = SECTIONS.flatMap((g) => g.items).filter((s) => s.soon)

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/review" replace /> },
      { path: 'review', element: <ReviewPage /> },
      { path: 'review/:gameId', element: <ReviewPage /> },
      { path: 'explore', element: <ExplorePage /> },
      { path: 'openings', element: <OpeningsPage /> },
      { path: 'endgames', element: <EndgamesPage /> },
      { path: 'tactics', element: <TacticsPage /> },
      ...soon.map((s) => ({ path: s.path.slice(1), element: <ComingSoon section={s} /> })),
      { path: '*', element: <Navigate to="/review" replace /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  </StrictMode>,
)
