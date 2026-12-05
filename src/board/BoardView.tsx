// The board in three views: 3D, PCB and Schematic. Viewers are lazy-loaded (they're heavy: three.js,
// canvas renderers), and only the active tab is mounted, so there is never more than one WebGL context.
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type { CircuitJson } from './build'

const load3d = () => import('@tscircuit/3d-viewer')
const loadPcb = () => import('@tscircuit/pcb-viewer')
const loadSchematic = () => import('@tscircuit/schematic-viewer')
const CadViewer = lazy(() => load3d().then((m) => ({ default: m.CadViewer })))
const PcbViewer = lazy(() => loadPcb().then((m) => ({ default: m.PCBViewer })))
const SchematicViewer = lazy(() => loadSchematic().then((m) => ({ default: m.SchematicViewer })))

/** Fetch the viewer code ahead of time (the 3D one is ~3.8 MB gzipped), e.g. while the agent works. */
export function preloadBoardViews(): void {
  void load3d().catch(() => {})
  void loadPcb().catch(() => {})
  void loadSchematic().catch(() => {})
}

export type BoardTab = '3d' | 'pcb' | 'schematic'

type Props = {
  circuitJson?: CircuitJson | null
  building?: boolean
  /** Height of the viewer area in px. */
  height?: number
  tab?: BoardTab
  onTabChange?: (tab: BoardTab) => void
  className?: string
}

export function BoardView({ circuitJson, building = false, height = 480, tab, onTabChange, className }: Props) {
  const [localTab, setLocalTab] = useState<BoardTab>('3d')
  const active = tab ?? localTab
  const setActive = (t: string) => {
    setLocalTab(t as BoardTab)
    onTabChange?.(t as BoardTab)
  }
  const hasBoard = Boolean(circuitJson && circuitJson.length > 0)

  return (
    <Tabs value={active} onValueChange={setActive} className={className}>
      <TabsList>
        <TabsTrigger value="3d">3D</TabsTrigger>
        <TabsTrigger value="pcb">PCB</TabsTrigger>
        <TabsTrigger value="schematic">Schematic</TabsTrigger>
      </TabsList>

      <div className="relative overflow-hidden rounded-md border" style={{ height }}>
        {!hasBoard ? (
          building ? (
            <Skeleton className="size-full rounded-none" />
          ) : (
            <div className="text-muted-foreground grid size-full place-items-center text-sm">No board yet.</div>
          )
        ) : (
          <ViewerBoundary resetKey={circuitJson}>
            <Suspense fallback={<Skeleton className="size-full rounded-none" />}>
              <TabsContent value="3d" className="size-full">
                <CadViewer circuitJson={circuitJson!} />
              </TabsContent>
              <TabsContent value="pcb" className="size-full">
                <MeasuredHeight>{(h) => <PcbViewer circuitJson={circuitJson!} height={h} renderer="canvas" />}</MeasuredHeight>
              </TabsContent>
              <TabsContent value="schematic" className="size-full">
                <SchematicViewer circuitJson={circuitJson!} containerStyle={{ height: '100%', width: '100%' }} />
              </TabsContent>
            </Suspense>
          </ViewerBoundary>
        )}

        {building && hasBoard && (
          <div className="bg-background/80 text-muted-foreground absolute top-2 right-2 rounded-md border px-2 py-1 text-xs">
            Building…
          </div>
        )}
      </div>
    </Tabs>
  )
}

/** PcbViewer needs a pixel height; give it the container's. (renderer="canvas": its WebGPU default fails without a WebGPU adapter.) */
function MeasuredHeight({ children }: { children: (height: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setH(Math.floor(entry.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="size-full">
      {h > 0 && children(h)}
    </div>
  )
}

/** A viewer crash shows a message instead of taking the page down. Resets when the board changes. */
class ViewerBoundary extends Component<{ resetKey: unknown; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    if (this.state.error)
      return (
        <div className={cn('text-muted-foreground grid size-full place-items-center p-6 text-center text-sm')}>
          This view couldn't draw the board: {this.state.error.message}
        </div>
      )
    return this.props.children
  }
}
