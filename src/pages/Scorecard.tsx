// /scorecard: the 10 test doodles, each scored on four checks. Data: samples/scorecard/results.json, written by
// `pnpm scorecard`. In the design system (docs/DESIGN.md): the doodles on paper sheets, the totals on a device screen.
import { ArrowLeft, Check, Eye, X } from 'lucide-react'
import { Mascot } from '@/components/brand/Mascot'
import { Device, Engraved, Readout, Screen, Sheet } from '@/components/brand/materials'
import { PhotoOverlay } from '@/components/PhotoOverlay'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import data from '../../samples/scorecard/results.json'
import type { CheckName, ScorecardResults, ScoreRow, Verdict } from './scorecard-types'

const results = data as unknown as ScorecardResults

const photos = import.meta.glob('../../samples/scorecard/*.{png,jpg,jpeg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>
const photoUrl = (file: string) => photos[`../../samples/scorecard/${file}`]

const CHECKS: { key: CheckName; label: string; what: string }[] = [
  { key: 'intent', label: 'Intent', what: 'Light count, colours and triggers match the back of the card, after the documented swaps.' },
  { key: 'placement', label: 'Placement', what: 'Each light sits inside the feature it was meant for.' },
  { key: 'honesty', label: 'Honesty', what: 'Anything Napkin can’t do is named, never dropped silently.' },
  { key: 'board', label: 'Board', what: 'The board routes with zero errors.' },
]

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const runDate = new Date(results.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Totals for the screen. Real numbers from the run only.
const times = results.rows.map((r) => r.totalMs).filter((ms) => ms > 0)
const averageMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : undefined
const fastestMs = times.length ? Math.min(...times) : undefined
const tracedRows = results.rows.filter((r) => r.cut != null)
const cutCount = tracedRows.filter((r) => r.cut?.used).length

function Mark({ label, verdict }: { label: string; verdict: Verdict }) {
  const Icon = verdict.pass === true ? Check : verdict.pass === false ? X : Eye
  const state = verdict.pass === true ? 'passed' : verdict.pass === false ? 'failed' : 'not judged yet'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`${label}: ${state}. ${verdict.reason}`}
          className={cn(
            'flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 font-mono text-[11px] leading-4 outline-none focus-visible:ring-2 focus-visible:ring-blue/50',
            verdict.pass === true && 'border-ink/15 text-ink/75 hover:border-ink/30',
            verdict.pass === false && 'border-ink bg-ink text-screen-fg',
            verdict.pass === null && 'border-dashed border-ink/40 text-ink/70',
          )}
        >
          <Icon className="size-3" strokeWidth={verdict.pass === true ? 2.25 : 2.5} />
          {label}
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{verdict.reason}</TooltipContent>
    </Tooltip>
  )
}

function DoodleSheet({ row }: { row: ScoreRow }) {
  const failing = CHECKS.filter((c) => row.checks[c.key].pass !== true)
  const src = photoUrl(row.image)
  return (
    // At grid size the overlay's landmark labels collide, so they show only while the sheet is hovered or focused.
    // (Targets PhotoOverlay's label spans, the only whitespace-nowrap elements in it.)
    <Sheet
      ticks={false}
      className="group flex flex-col gap-3 p-4 [&_.whitespace-nowrap]:opacity-0 [&_.whitespace-nowrap]:transition-opacity focus-within:[&_.whitespace-nowrap]:opacity-100 hover:[&_.whitespace-nowrap]:opacity-100"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-[15px] font-medium tracking-[-0.01em] capitalize">
          <span className="font-dots text-lg font-bold text-ink/45">{String(row.n).padStart(2, '0')}</span>
          {row.name}
        </h2>
        <span className={cn('text-xs', row.pass ? 'text-ink' : 'text-ink/50 line-through')}>{row.pass ? 'Counts' : 'Doesn’t count'}</span>
      </header>
      <p className="min-h-8 text-xs leading-snug text-ink/60">“{row.card}”</p>
      {src ? (
        <div className="[&_img]:mix-blend-multiply">
          <PhotoOverlay src={src} spec={row.spec ?? undefined} className="rounded-[3px]" />
        </div>
      ) : (
        <div className="grid aspect-square place-items-center rounded-[3px] border border-dashed border-ink/20 text-xs text-ink/50">Photo missing</div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {CHECKS.map((c) => (
          <Mark key={c.key} label={c.label} verdict={row.checks[c.key]} />
        ))}
      </div>
      {failing.length > 0 && (
        <ul className="space-y-1 text-xs text-ink/60">
          {failing.map((c) => (
            <li key={c.key}>
              <span className="text-ink">{c.label}:</span> {row.checks[c.key].reason}
            </li>
          ))}
        </ul>
      )}
      <footer className="mt-auto flex justify-between border-t border-ink/10 pt-2.5 font-mono text-[11px] text-ink/55 tabular-nums">
        <span>{seconds(row.totalMs)}</span>
        <span>{row.real ? 'photo' : 'test drawing'}</span>
      </footer>
    </Sheet>
  )
}

export default function Scorecard() {
  const synthetic = results.rows.filter((r) => !r.real).length
  const pending = results.rows.filter((r) => r.checks.placement.pass === null).length
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between gap-4 px-5 py-3.5 md:px-6">
        <a href="/" className="flex items-center gap-2.5 rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-blue/50">
          <Mascot size={34} mood="done" />
          <span className="text-[22px] font-medium tracking-[-0.03em]">napkin</span>
        </a>
        <Button variant="ghost" asChild>
          <a href="/app">
            <ArrowLeft /> Back to the app
          </a>
        </Button>
      </header>

      <main className="flex flex-col gap-10 px-5 pb-10 md:px-6">
        <section className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-5 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)]">
          <Sheet className="flex flex-col justify-between gap-8 p-6 md:p-10">
            <Engraved>Scorecard</Engraved>
            <div className="flex flex-col gap-5">
              <h1 className="max-w-[16ch] text-[44px] leading-[0.98] font-medium tracking-[-0.04em] text-balance md:text-[64px]">
                {results.headline}
              </h1>
              <p className="max-w-[60ch] text-[15px] leading-relaxed text-ink/65">
                Each doodle went through the real agent and the real board builder on {runDate}. A doodle counts only if it passes all four
                checks.{' '}
                {synthetic === results.rows.length
                  ? 'These are clean test drawings made by a script, not photos of marker on card, so placement is checked against the drawing’s true shapes.'
                  : `${results.rows.length - synthetic} of ${results.rows.length} are real photos; their placement is judged by eye.`}
                {pending > 0 && ` ${pending} still ${pending === 1 ? 'needs' : 'need'} a placement judgement.`}
              </p>
            </div>
            <dl className="grid gap-x-8 gap-y-4 border-t border-ink/10 pt-6 sm:grid-cols-2">
              {CHECKS.map((c) => (
                <div key={c.key} className="flex flex-col gap-1.5">
                  <dt>
                    <Engraved className="text-ink/70">{c.label}</Engraved>
                  </dt>
                  <dd className="text-sm leading-snug text-ink/65">{c.what}</dd>
                </div>
              ))}
            </dl>
          </Sheet>

          <Device className="flex flex-col gap-3">
            <Screen className="flex flex-1 flex-col justify-between gap-10 p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <Engraved onScreen>Doodles that count</Engraved>
                <Engraved onScreen className="normal-case tracking-normal">
                  {results.model} · {runDate}
                </Engraved>
              </div>
              {/* 120 px dots don't fit a phone screen; the same readout at 72 px there. */}
              <Readout value={`${results.passed}/${results.total}`} label="Passed all four checks" size="lg" className="sm:hidden" />
              <Readout value={`${results.passed}/${results.total}`} label="Passed all four checks" size="xl" className="hidden sm:flex" />
              <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-6 sm:gap-6">
                {averageMs !== undefined && <Readout value={(averageMs / 1000).toFixed(1)} unit="s" label="Average time" size="sm" />}
                {fastestMs !== undefined && <Readout value={(fastestMs / 1000).toFixed(1)} unit="s" label="Fastest" size="sm" />}
                {tracedRows.length > 0 && <Readout value={`${cutCount}/${tracedRows.length}`} label="Cut to drawing" size="sm" />}
              </div>
            </Screen>
            <div className="flex items-center justify-between gap-4 px-2 pt-0.5 pb-1">
              <Engraved>Times run from photo in to board built</Engraved>
              <Engraved className="text-ink/40">napkin</Engraved>
            </div>
          </Device>
        </section>

        <section className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-label="The doodles">
          {results.rows.map((row) => (
            <DoodleSheet key={row.n} row={row} />
          ))}
        </section>
      </main>
    </div>
  )
}
