// Dev only: /?dev=look&stage=draw|understand|board shows the design system (docs/DESIGN.md) on the saved cat run,
// offline. It is the reference the app's panels are built to match.
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, Camera, Download, Mic, RotateCcw, Upload } from 'lucide-react'
import { Mascot, type MascotMood } from '@/components/brand/Mascot'
import { Device, Engraved, LedLens, Readout, Screen, Sheet, Studio } from '@/components/brand/materials'
import { PhotoOverlay } from '@/components/PhotoOverlay'
import { Button } from '@/components/ui/button'
import type { Board, Step } from '@/hooks/use-napkin'
import { describeGroup, lightRows } from '@/lib/edit-spec'
import { SAMPLES } from '@/lib/samples'
import { cn } from '@/lib/utils'
import type { IntentSpec } from '../../core/schema.js'
import { summarize } from '../../core/summary.js'

const Board3D = lazy(() => import('@/board/Board3D'))

type Run = { steps: Step[]; spec: IntentSpec; agentMs: number; board: Board }
type Stage = 'draw' | 'understand' | 'board'

export default function Look() {
  const stage = (new URLSearchParams(location.search).get('stage') ?? 'draw') as Stage
  const cat = SAMPLES.find((s) => s.id === 'cat')!
  const [run, setRun] = useState<Run>()
  useEffect(() => {
    void fetch(cat.runUrl!).then(async (r) => setRun(await r.json()))
  }, [cat.runUrl])

  // stage=render: just the 3D board on a transparent page, for the hero image (public/hero-board.webp).
  if (stage === ('render' as Stage))
    return (
      <div className="h-svh [&_button]:hidden" style={{ background: 'transparent' }}>
        <style>{'body{background:transparent!important}'}</style>
        {run && (
          <Suspense>
            <Board3D circuitJson={run.board.circuitJson as never} />
          </Suspense>
        )}
      </div>
    )

  return (
    <div className="flex min-h-svh flex-col md:h-svh">
      <Header stage={stage} />
      <main className="grid min-h-0 flex-1 gap-5 px-5 pb-5 md:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] md:px-6 md:pb-6">
        {stage === 'draw' ? <DrawSheet /> : <PhotoSheet src={cat.url} spec={run?.spec} stage={stage} />}
        {stage === 'draw' && <HowDevice />}
        {stage === 'understand' && run && <AgentDevice run={run} />}
        {stage === 'board' && run && <BoardStudio run={run} />}
      </main>
    </div>
  )
}

function Header({ stage }: { stage: Stage }) {
  const steps: [Stage, string][] = [
    ['draw', 'Draw'],
    ['understand', 'Read'],
    ['board', 'Build'],
  ]
  return (
    <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-4 md:px-6">
      <div className="flex items-center gap-1.5">
        <Mascot size={36} mood={(new URLSearchParams(location.search).get('mood') as MascotMood | null) ?? (stage === 'board' ? 'done' : 'idle')} />
        <img src="/brand/napkin-wordmark.svg" alt="Napkin" className="h-[21px] w-auto" />
      </div>
      <ol className="hidden items-center gap-6 md:flex">
        {steps.map(([id, label], i) => (
          <li
            key={id}
            className={cn('flex items-baseline gap-2 text-sm', id === stage ? 'text-ink' : 'text-ink/40')}
            aria-current={id === stage ? 'step' : undefined}
          >
            <span className="font-dots text-base font-bold">{i + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className="flex justify-end gap-2">
        {stage !== 'draw' && (
          <>
            <Button variant="ghost">
              <RotateCcw /> New drawing
            </Button>
            <Button variant="outline">
              <Upload /> Upload photo
            </Button>
          </>
        )}
      </div>
    </header>
  )
}

/* ---------- Paper ---------- */

function DrawSheet() {
  return (
    <Sheet className="flex min-h-[560px] flex-col p-8 md:p-12">
      <SheetLabel>Your drawing</SheetLabel>
      <div className="flex flex-1 flex-col justify-center gap-7 py-8">
        <h1 className="max-w-[11ch] text-[56px] leading-[0.95] font-medium tracking-[-0.045em] text-balance md:text-[88px]">
          Draw it on a napkin.
        </h1>
        <p className="text-muted-foreground max-w-[44ch] text-base leading-relaxed">
          Sketch a shape and write what should light up, like “eyes glow red, press the nose”. Take a photo, and Napkin turns it into a
          circuit board you can order.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg">
            <Upload /> Upload photo
          </Button>
          <Button size="lg" variant="outline">
            <Camera /> Use camera
          </Button>
          <span className="text-muted-foreground text-sm">or drop a photo anywhere on this sheet</span>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Engraved>Or try one of ours</Engraved>
        <div className="grid grid-cols-3 gap-3">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="group flex items-center gap-3 rounded-[6px] border border-ink/10 bg-white/60 p-2 text-left transition-colors hover:border-ink/25"
            >
              <img src={s.url} alt="" className="size-14 shrink-0 rounded-[3px] bg-white object-cover mix-blend-multiply" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="text-muted-foreground block truncate text-xs">{s.note}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function PhotoSheet({ src, spec }: { src: string; spec?: IntentSpec; stage: Stage }) {
  return (
    <Sheet className="flex min-h-[420px] flex-col p-8">
      <SheetLabel>Your drawing</SheetLabel>
      <div className="grid min-h-0 flex-1 place-items-center py-4 [&_img]:max-h-[calc(100svh-220px)] [&_img]:mix-blend-multiply">
        <PhotoOverlay src={src} spec={spec} />
      </div>
      {spec && <Engraved className="self-end">Blue marks: what Napkin read</Engraved>}
    </Sheet>
  )
}

function SheetLabel({ children }: { children: ReactNode }) {
  return <Engraved className="relative">{children}</Engraved>
}

/* ---------- Screen ---------- */

function HowDevice() {
  const cat = SAMPLES.find((s) => s.id === 'cat')
  return (
    <Studio className="flex min-h-[560px] flex-col">
      <div className="flex items-start justify-between p-5">
        <Engraved>What you get</Engraved>
        {cat && (
          <figure className="flex items-center gap-3">
            <figcaption className="text-right text-xs leading-snug text-ink/60">
              Made from
              <br />
              this drawing
            </figcaption>
            <img src={cat.url} alt="The cat drawing this board came from" className="mat-sheet size-16 rotate-[-3deg] p-1 mix-blend-multiply" />
          </figure>
        )}
      </div>
      <div className="relative grid min-h-0 flex-1 place-items-center px-8">
        <img
          src="/hero-board.webp"
          alt="The cat drawing as a real circuit board: cat-shaped, two red LED eyes, a button for a nose"
          className="max-h-full w-auto max-w-[min(100%,520px)] object-contain drop-shadow-[0_28px_30px_rgb(23_23_23/0.28)]"
        />
      </div>
      <Device className="m-4 mt-2 flex flex-col gap-2.5 rounded-[18px] p-2.5">
        <Screen className="grid grid-cols-3 gap-6 rounded-[9px] px-6 pt-6 pb-5">
          <Readout value="6" label="Lights at most" size="lg" />
          <Readout value="4" label="Colours" size="lg" />
          <Readout value="3" label="Ways to light" size="lg" />
        </Screen>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-2.5 pb-1">
          <div className="flex items-center gap-4">
            {(['red', 'orange', 'yellow', 'green'] as const).map((c) => (
              <span key={c} className="flex items-center gap-1.5">
                <LedLens color={c} size={11} />
                <Engraved>{c}</Engraved>
              </span>
            ))}
          </div>
          <Engraved>Always on · press · flip a switch</Engraved>
        </div>
      </Device>
    </Studio>
  )
}

function AgentDevice({ run }: { run: Run }) {
  const s = summarize(run.spec)
  const rows = lightRows(run.spec)
  return (
    <Device className="flex min-h-[520px] flex-col gap-3">
      <Screen className="flex flex-1 flex-col gap-6 p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <Mascot size={30} mood="done" />
            <span className="text-[15px]">Read your drawing</span>
          </div>
          <Readout value={(run.agentMs / 1000).toFixed(1)} unit="s" label="Reading time" size="md" className="items-end" />
        </div>
        <ol className="grid gap-2 font-mono text-[13px]">
          {run.steps.map((st, i) => (
            <li key={i} className="flex gap-3 text-screen-dim">
              <span className="w-10 shrink-0 tabular-nums">{(st.at / 1000).toFixed(1)}</span>
              <span className="min-w-0 flex-1">{st.label}</span>
            </li>
          ))}
        </ol>
        <div className="mt-auto grid gap-3 border-t border-white/10 pt-5">
          <p className="text-[26px] leading-[1.15] font-medium tracking-[-0.02em] text-balance">{s.headline}</p>
          {s.notes.map((n, i) => (
            <p key={i} className="max-w-[56ch] text-sm text-screen-dim">
              {n}
            </p>
          ))}
        </div>
      </Screen>
      <div className="flex items-end justify-between gap-4 px-1.5 pt-1 pb-0.5">
        <div className="flex gap-5">
          {rows.map((r) => {
            const g = run.spec.groups.find((x) => x.id === r.group)!
            return (
              <button key={r.at} type="button" className="flex flex-col items-center gap-2" aria-label={`${r.label}: change colour`}>
                <span className="key-alu grid size-12 place-items-center rounded-full">
                  <LedLens color={r.color} size={18} />
                </span>
                <span className="text-center">
                  <span className="block text-xs font-medium">{sentence(r.label)}</span>
                  <Engraved className="block text-[9.5px]">{describeGroup(run.spec, g)}</Engraved>
                </span>
              </button>
            )
          })}
        </div>
        <Button size="lg" className="mb-5 px-7">
          Build it <ArrowRight />
        </Button>
      </div>
    </Device>
  )
}

/* ---------- Studio ---------- */

function BoardStudio({ run }: { run: Run }) {
  const b = run.board
  const total = run.agentMs + b.ms
  return (
    <Studio className="flex min-h-[560px] flex-col">
      <div className="flex items-center justify-between p-4">
        <div className="key-alu flex gap-0.5 rounded-[10px] p-0.5">
          {['3D', 'PCB', 'Schematic'].map((t, i) => (
            <span key={t} className={cn('rounded-[8px] px-3 py-1.5 text-sm', i === 0 ? 'bg-ink text-screen-fg' : 'text-ink/60')}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <Suspense>
          <Board3D circuitJson={b.circuitJson as never} />
        </Suspense>
      </div>
      <Device className="m-4 mt-0 flex flex-col gap-3 rounded-[18px] p-2.5">
        <Screen className="grid grid-cols-[auto_auto_auto_auto] justify-between gap-6 rounded-[9px] px-6 py-5">
          <Readout value={(total / 1000).toFixed(1)} unit="s" label="Doodle to board" size="md" />
          <Readout value={b.stats.leds} label="Lights" size="md" />
          <Readout value={b.stats.currentMa} unit="mA" label="Current" size="md" />
          <Readout value={`${Math.round(b.stats.widthMm)}×${Math.round(b.stats.heightMm)}`} unit="mm" label="Board size" size="md" />
        </Screen>
        <div className="flex items-center gap-2">
          <input
            placeholder="Change it: “make the eyes green”"
            className="mat-screen h-10 min-w-0 flex-1 rounded-[9px] px-4 text-sm outline-none placeholder:text-screen-dim focus-visible:ring-2 focus-visible:ring-blue"
          />
          <Button variant="outline" size="icon" aria-label="Say it">
            <Mic />
          </Button>
          <Button variant="outline">Change it</Button>
          <Button>
            <Download /> Download files
          </Button>
        </div>
      </Device>
    </Studio>
  )
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
