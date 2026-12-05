// What a board can have today, said plainly on the device, and the test doodles on paper.
// The scorecard numbers come from samples/scorecard/results.json; the doodles are small copies in public/landing/proof/.
import { ArrowRight, Check } from 'lucide-react'
import { Device, Engraved, LedLens, Readout, Screen, Sheet } from '@/components/brand/materials'
import { cn } from '@/lib/utils'
import { passed, rows, total } from '../../../samples/scorecard/results.json'
import { trimNote } from './replay'

const COLOURS = ['red', 'orange', 'yellow', 'green'] as const

/** The limits, on the screen: three dot-matrix numbers, then what it can't do, in plain words. */
export function LimitsDevice({ className }: { className?: string }) {
  return (
    <Device className={cn('flex flex-col gap-2.5 p-2.5', className)}>
      <Screen className="flex flex-col gap-7 px-6 pt-6 pb-7 md:px-7">
        <Engraved onScreen>What a board can have today</Engraved>
        <div className="flex flex-col gap-8">
          <div className="grid grid-cols-3 gap-4">
            <Readout value="6" label="Lights at most" size="xl" className="max-md:[&_.font-dots]:text-[72px]" />
            <Readout value="4" label="Colours" size="xl" className="max-md:[&_.font-dots]:text-[72px]" />
            <Readout value="3" label="Ways to light" size="xl" className="max-md:[&_.font-dots]:text-[72px]" />
          </div>
          {/* Said the way the screen gives its answers: one plain line, then the details. */}
          <div className="grid gap-3 border-t border-white/10 pt-6">
            <p className="text-[22px] leading-[1.15] font-medium tracking-[-0.02em] text-screen-fg md:text-[26px]">Runs on a coin cell.</p>
            <ul className="grid gap-1.5 text-sm text-screen-dim">
              <li>No motors, no sensors, no blinking.</li>
              <li>No blue or pink: a coin cell can’t drive them.</li>
              <li>Ask for more and it says no, and says why.</li>
            </ul>
          </div>
        </div>
      </Screen>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-2.5 pb-1">
        <div className="flex items-center gap-4">
          {COLOURS.map((c) => (
            <span key={c} className="flex items-center gap-1.5">
              <LedLens color={c} size={11} />
              <Engraved>{c}</Engraved>
            </span>
          ))}
        </div>
        <Engraved>Always on · press · flip a switch</Engraved>
      </div>
    </Device>
  )
}

// What the test doodles asked for that a board can't do, and what Napkin said back (from the scorecard).
const SAID = [
  ...rows.flatMap((r) => r.spec.unsupported.map((u) => ({ key: `${r.n}-${u.ask}`, name: r.name, ask: u.ask, said: u.reason }))),
  ...rows.flatMap((r) => r.spec.notes.map((n, i) => ({ key: `${r.n}-n${i}`, name: r.name, ask: r.card, said: trimNote(n) }))),
].filter((x) => x.said)

/** The ten test doodles, each with its result (a blue mark where it passed), and what it said no to. */
export function ProofSheet({ className }: { className?: string }) {
  return (
    <Sheet className={cn('flex flex-col gap-6 p-6 md:p-8', className)}>
      <Engraved>The test doodles</Engraved>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <p className="font-dots text-[72px] leading-[0.8] font-bold tabular-nums [@media(min-width:1280px)_and_(min-height:860px)]:text-[120px]">
          {passed}/{total}
        </p>
        <p className="max-w-[34ch] pb-1 text-sm leading-relaxed text-muted-foreground">
          became the board their note asked for. They are drawn by a script, not photographed, and checked by code.
        </p>
      </div>
      <ul className="grid grid-cols-5 gap-2 sm:gap-3">
        {rows.map((r) => (
          <li key={r.n} className="min-w-0">
            <div className="relative">
              <img
                src={`/landing/proof/${r.image.replace(/\.\w+$/, '.webp')}`}
                alt={`Test doodle ${r.n}, ${r.name}: “${r.card}”`}
                className="block aspect-square w-full rounded-[3px] bg-white mix-blend-multiply"
                loading="lazy"
              />
              {r.pass && (
                <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-blue text-white" aria-hidden>
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </div>
            <p className="mt-1.5 truncate text-xs text-muted-foreground capitalize">
              {r.name}
              <span className="sr-only">{r.pass ? ', passed' : ', failed'}</span>
            </p>
          </li>
        ))}
      </ul>
      <div className="grid gap-2.5">
        <Engraved>What it said no to</Engraved>
        <ul className="grid gap-1.5 text-sm leading-snug">
          {SAID.slice(0, 4).map((x, i) => (
            // On short laptop screens, two of them, so the sheet still fits.
            <li key={x.key} className={cn('grid grid-cols-[64px_minmax(0,1fr)] gap-3', i >= 2 && 'md:[@media(max-height:860px)]:hidden')}>
              <span className="text-muted-foreground capitalize">{x.name}</span>
              <span className="min-w-0">
                <span className="text-muted-foreground">“{x.ask}”: </span>
                {x.said}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <a
        href="/scorecard"
        className="mt-auto inline-flex items-center gap-1.5 self-start rounded-[4px] text-sm font-medium text-ink outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-blue"
      >
        See every check <ArrowRight className="size-4" />
      </a>
    </Sheet>
  )
}
