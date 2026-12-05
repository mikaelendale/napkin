// The board in three views: 3D, PCB and Schematic. Viewers are lazy-loaded (they're heavy: three.js,
// canvas renderers), and only the active tab is mounted, so there is never more than one WebGL context.
// Look (docs/DESIGN.md): the 3D board stands on the studio sweep with nothing around it; PCB and Schematic are the
// digital views, so they sit inside a black screen inset. The view switch is an aluminium segmented key.
import { Component, lazy, Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { SchematicViewer as SchematicViewerType } from '@tscircuit/schematic-viewer'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { Mascot } from '@/components/brand/Mascot'
import { Engraved, Screen } from '@/components/brand/materials'
import { cn } from '@/lib/utils'
import type { CircuitJson } from './build'

const load3d = () => import('./Board3D')
const loadPcb = () => import('@tscircuit/pcb-viewer')
const loadSchematic = () => import('@tscircuit/schematic-viewer')
const Board3D = lazy(load3d)
const PcbViewer = lazy(() => loadPcb().then((m) => ({ default: m.PCBViewer })))
const SchematicViewer = lazy(() => loadSchematic().then((m) => ({ default: m.SchematicViewer })))

/** Fetch the viewer code ahead of time (the 3D one is ~3.8 MB gzipped), e.g. while the agent works. */
export function preloadBoardViews(): void {
  void load3d().catch(() => {})
  void loadPcb().catch(() => {})
  void loadSchematic().catch(() => {})
}

export type BoardTab = '3d' | 'pcb' | 'schematic'

/** The schematic drawn as the device's screen draws things: light lines on black, wires in the one blue. */
const SCHEMATIC_ON_SCREEN: ComponentProps<typeof SchematicViewerType>['colorOverrides'] = {
  schematic: {
    background: '#101010',
    grid: '#1b1b1a',
    component_outline: '#f2f2ee',
    component_body: '#161615',
    wire: '#078aff',
    junction: '#078aff',
    bus: '#078aff',
    bus_junction: '#078aff',
    reference: '#f2f2ee',
    value: '#8c8c86',
    pin: '#c9c9c4',
    pin_name: '#c9c9c4',
    pin_number: '#8c8c86',
    net_name: '#8c8c86',
    label_local: '#f2f2ee',
    label_global: '#f2f2ee',
    label_hier: '#f2f2ee',
    label_background: '#101010',
    note: '#8c8c86',
    fields: '#8c8c86',
  },
}

const TABS: [BoardTab, string][] = [
  ['3d', '3D'],
  ['pcb', 'PCB'],
  ['schematic', 'Schematic'],
]

type Props = {
  circuitJson?: CircuitJson | null
  building?: boolean
  /** Fixed height of the view area in px. Without it the view fills its parent (a flex column). */
  height?: number
  tab?: BoardTab
  onTabChange?: (tab: BoardTab) => void
  /** Controls on the right of the view switch (the Board step's switches). */
  aside?: ReactNode
  /** Dim the board: a change is rebuilding it and the old one stays up meanwhile. */
  dimmed?: boolean
  /** Shown while the first board builds (the live build figure). Defaults to the mascot with a sentence. */
  buildFigure?: ReactNode
  /** Shown while the 3D view's code loads, right after the build (the build figure, finished and still). */
  loadingFigure?: ReactNode
  /** Laid over the view area (e.g. the "Rebuilding" label, an error). */
  children?: ReactNode
  className?: string
}

export function BoardView({
  circuitJson,
  building = false,
  height,
  tab,
  onTabChange,
  aside,
  dimmed,
  buildFigure,
  loadingFigure,
  children,
  className,
}: Props) {
  const [localTab, setLocalTab] = useState<BoardTab>('3d')
  const active = tab ?? localTab
  const setActive = (t: string) => {
    setLocalTab(t as BoardTab)
    onTabChange?.(t as BoardTab)
  }
  const hasBoard = Boolean(circuitJson && circuitJson.length > 0)

  return (
    <TabsPrimitive.Root value={active} onValueChange={setActive} className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 p-4 pb-2">
        <TabsPrimitive.List
          aria-label="Board view"
          className="flex shrink-0 gap-0.5 rounded-[10px] bg-[linear-gradient(180deg,#f8f8f5,#e7e7e3)] p-0.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.95),0_0_0_1px_rgb(23_23_23/0.13),0_1.5px_0_1px_rgb(23_23_23/0.09)]"
        >
          {TABS.map(([value, label]) => (
            <TabsPrimitive.Trigger
              key={value}
              value={value}
              className="rounded-[8px] px-3 py-1.5 text-sm text-ink/60 transition-colors duration-100 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-blue/50 data-[state=active]:bg-ink data-[state=active]:text-screen-fg data-[state=active]:shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_1px_1px_rgb(0_0_0/0.25)]"
            >
              {label}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>
        {aside}
      </div>

      <div className={cn('relative min-h-0', height === undefined && 'flex-1')} style={height ? { height } : undefined}>
        {!hasBoard ? (
          building ? (
            (buildFigure ?? <BuildingNote />)
          ) : (
            <div className="grid size-full place-items-center">
              <Engraved>No board yet</Engraved>
            </div>
          )
        ) : (
          <div className={cn('absolute inset-0 transition-opacity duration-500', dimmed && 'pointer-events-none opacity-35')}>
            {loadingFigure && <Handoff show={active === '3d'}>{loadingFigure}</Handoff>}
            <ViewerBoundary resetKey={circuitJson}>
              <Suspense fallback={active === '3d' && loadingFigure ? loadingFigure : <LoadingView tab={active} />}>
                {/* The hand-over from the build figure: the 3D board fades in over ~200 ms. */}
                <TabsPrimitive.Content value="3d" className="animate-in fade-in absolute inset-0 duration-200 outline-none">
                  <Board3D circuitJson={circuitJson!} />
                </TabsPrimitive.Content>
                <TabsPrimitive.Content value="pcb" className="absolute inset-x-4 top-1 bottom-4 outline-none">
                  <ScreenInset>
                    <MeasuredHeight>{(h) => <PcbViewer circuitJson={circuitJson!} height={h} renderer="canvas" />}</MeasuredHeight>
                  </ScreenInset>
                </TabsPrimitive.Content>
                <TabsPrimitive.Content value="schematic" className="absolute inset-x-4 top-1 bottom-4 outline-none">
                  <ScreenInset>
                    <SchematicViewer
                      circuitJson={circuitJson!}
                      colorOverrides={SCHEMATIC_ON_SCREEN}
                      containerStyle={{ height: '100%', width: '100%', background: '#101010' }}
                    />
                  </ScreenInset>
                </TabsPrimitive.Content>
              </Suspense>
            </ViewerBoundary>
          </div>
        )}
        {children}
      </div>
    </TabsPrimitive.Root>
  )
}

/**
 * The hand-over from the build figure to the 3D board: the finished figure stays under the viewer's (transparent)
 * canvas until the board is framed in it (Board3D's data-framed), then fades out over 200 ms. Mounted once per
 * board shown; gone after that.
 */
function Handoff({ show, children }: { show: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'wait' | 'out' | 'gone'>('wait')
  useEffect(() => {
    if (phase === 'gone') return
    if (phase === 'out') {
      const t = window.setTimeout(() => setPhase('gone'), 220)
      return () => window.clearTimeout(t)
    }
    let timer = 0
    const t0 = performance.now()
    let raf = requestAnimationFrame(function look(t) {
      const host = ref.current?.parentElement
      const up = [...(host?.querySelectorAll('.napkin-3d[data-framed] canvas') ?? [])].some((c) => c.getBoundingClientRect().width > 200)
      // A frame or two for the board to paint once its canvas is in; give up waiting after 15 s.
      if (up || t - t0 > 15000) timer = window.setTimeout(() => setPhase('out'), up ? 250 : 0)
      else raf = requestAnimationFrame(look)
    })
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [phase])
  if (phase === 'gone') return null
  return (
    <div
      ref={ref}
      aria-hidden
      className={cn('pointer-events-none absolute inset-0', !show && 'hidden', phase === 'out' && 'animate-out fade-out fill-mode-forwards duration-200')}
    >
      {children}
    </div>
  )
}

/** The digital views sit inside black glass, like the device's own screen. */
function ScreenInset({ children }: { children: ReactNode }) {
  return (
    <Screen className="size-full p-1.5">
      <div className="size-full overflow-hidden rounded-[6px]">{children}</div>
    </Screen>
  )
}

/** First build of a board: say what is happening, with the mascot reading along. */
function BuildingNote() {
  return (
    <div className="animate-in fade-in grid size-full place-items-center duration-300" role="status">
      <div className="flex flex-col items-center gap-4 text-center">
        <Mascot size={56} mood="reading" />
        <div className="space-y-1">
          <p className="text-lg font-medium tracking-[-0.01em]">Building the board</p>
          <p className="text-sm text-ink/60">Placing the parts and drawing the copper traces.</p>
        </div>
      </div>
    </div>
  )
}

function LoadingView({ tab }: { tab: BoardTab }) {
  return (
    <div className="grid size-full place-items-center" role="status">
      <Engraved>Loading the {tab === '3d' ? '3D' : tab === 'pcb' ? 'PCB' : 'schematic'} view</Engraved>
    </div>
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
        <div className="grid size-full place-items-center p-6 text-center text-sm text-ink/60">
          This view couldn't draw the board: {this.state.error.message}
        </div>
      )
    return this.props.children
  }
}
