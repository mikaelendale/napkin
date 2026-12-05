// /scorecard: the 10 test doodles, each scored on four checks. Data: samples/scorecard/results.json, written by
// `pnpm scorecard`. Monochrome per the plan; the only colour is the LED dots in the overlays.
import { ArrowLeft, Check, Eye, X } from 'lucide-react'
import { PhotoOverlay } from '@/components/PhotoOverlay'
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
            'flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs',
            verdict.pass === true ? 'text-foreground' : 'border-foreground text-foreground',
            verdict.pass === null && 'border-dashed',
          )}
        >
          <Icon className="size-3.5" strokeWidth={verdict.pass === true ? 2 : 2.5} />
          {label}
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{verdict.reason}</TooltipContent>
    </Tooltip>
  )
}

function DoodleCard({ row }: { row: ScoreRow }) {
  const failing = CHECKS.filter((c) => row.checks[c.key].pass !== true)
  return (
    // At grid size the overlay's landmark labels collide, so they show only while the card is hovered or focused.
    // (Targets PhotoOverlay's label spans, the only whitespace-nowrap elements in it.)
    <article className="group flex flex-col gap-3 rounded-xl border bg-card p-4 [&_.whitespace-nowrap]:opacity-0 [&_.whitespace-nowrap]:transition-opacity focus-within:[&_.whitespace-nowrap]:opacity-100 hover:[&_.whitespace-nowrap]:opacity-100">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">
          <span className="text-muted-foreground font-mono">{row.n}</span> {row.name}
        </h2>
        <span className={cn('text-xs', row.pass ? 'text-foreground' : 'text-muted-foreground line-through')}>{row.pass ? 'Counts' : 'Doesn’t count'}</span>
      </header>
      <p className="text-muted-foreground min-h-8 text-xs">“{row.card}”</p>
      {photoUrl(row.image) ? (
        <PhotoOverlay src={photoUrl(row.image)} spec={row.spec ?? undefined} className="rounded-md" />
      ) : (
        <div className="text-muted-foreground grid aspect-square place-items-center rounded-md border text-xs">Photo missing</div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {CHECKS.map((c) => (
          <Mark key={c.key} label={c.label} verdict={row.checks[c.key]} />
        ))}
      </div>
      {failing.length > 0 && (
        <ul className="text-muted-foreground space-y-1 text-xs">
          {failing.map((c) => (
            <li key={c.key}>
              <span className="text-foreground">{c.label}:</span> {row.checks[c.key].reason}
            </li>
          ))}
        </ul>
      )}
      <footer className="text-muted-foreground mt-auto flex justify-between font-mono text-xs">
        <span>{seconds(row.totalMs)}</span>
        <span>{row.real ? 'photo' : 'test drawing'}</span>
      </footer>
    </article>
  )
}

export default function Scorecard() {
  const synthetic = results.rows.filter((r) => !r.real).length
  const pending = results.rows.filter((r) => r.checks.placement.pass === null).length
  return (
    <div className="mx-auto flex min-h-svh max-w-7xl flex-col gap-8 px-6 py-6">
      <nav className="flex items-center justify-between">
        <a href="/" className="text-lg font-medium">
          Napkin
        </a>
        <a href="/" className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-sm">
          <ArrowLeft className="size-4" /> Back to the app
        </a>
      </nav>

      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-medium tracking-tight">{results.headline}</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          Each doodle went through the real agent ({results.model}, {results.designer}) and the real board builder on {runDate}. A doodle counts only if it
          passes all four checks.{' '}
          {synthetic === results.rows.length
            ? 'These are clean test drawings made by a script, not photos of marker on card, so placement is checked against the drawing’s true shapes.'
            : `${results.rows.length - synthetic} of ${results.rows.length} are real photos; their placement is judged by eye.`}
          {pending > 0 && ` ${pending} still ${pending === 1 ? 'needs' : 'need'} a placement judgement.`}
        </p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {CHECKS.map((c) => (
            <div key={c.key}>
              <dt className="font-medium">{c.label}</dt>
              <dd className="text-muted-foreground text-xs">{c.what}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {results.rows.map((row) => (
          <DoodleCard key={row.n} row={row} />
        ))}
      </section>
    </div>
  )
}
