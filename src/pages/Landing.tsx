// The landing page, built from the app's own parts (docs/DESIGN.md): paper, then screen, then board.
// 1. The drawing on paper beside the Napkin device, replaying a real saved run (HeroDemo).
// 2. The studio: the same run's board building itself, then the real board (BuildStudio).
// 3. What it makes today, plainly, on the device, and the test doodles on paper (Limits).
// 4. A sheet to start on, with the one blue action.
import { Mascot } from '@/components/brand/Mascot'
import { Engraved, Sheet } from '@/components/brand/materials'
import { BuildStudio } from '@/components/landing/BuildStudio'
import { GithubLink, Header } from '@/components/landing/Header'
import { HeroDemo } from '@/components/landing/HeroDemo'
import { LimitsDevice, ProofSheet } from '@/components/landing/Limits'
import { useInView } from '@/components/landing/replay'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

/** Where "Open Napkin" goes. The app moves to /app when the landing takes over /. */
export const APP_URL = '/app'

// One size per heading level.
const H1 = 'text-[44px] leading-[0.95] font-medium tracking-[-0.04em] text-balance xl:text-[72px]'
const H2 = 'text-[28px] leading-[1.05] font-medium tracking-[-0.03em] text-balance md:text-[44px]'
const LEAD = 'max-w-[48ch] text-base leading-relaxed text-pretty text-muted-foreground'

export default function Landing() {
  return (
    <div className="min-h-svh text-ink">
      {/* Paper and screen: the first screen, laid out like the app. */}
      <section className="flex flex-col md:h-svh md:min-h-[660px]">
        <Header appUrl={APP_URL} />
        <Lede className="px-5 pt-2 md:px-6 md:pt-0">
          <h1 className={H1}>Draw it. Napkin builds it.</h1>
          <p className={LEAD}>
            Photograph a doodle with a note on what should light up. Gemini reads it, plain code turns it into a real circuit board, and you get the
            files a factory needs.
          </p>
        </Lede>
        <HeroDemo className="min-h-0 flex-1 px-5 pb-5 md:px-6 md:pb-6" />
      </section>

      {/* The board, in the studio. */}
      <section className="flex flex-col pt-16 md:h-svh md:min-h-[660px] md:pt-6">
        <Lede className="px-5 md:px-6">
          <h2 className={H2}>Then plain code builds the board.</h2>
          <p className={LEAD}>No AI in this half. It places the parts, routes the copper, cuts the board to the shape of your drawing and prints it on top.</p>
        </Lede>
        <BuildStudio className="min-h-0 flex-1 px-5 pb-5 md:px-6 md:pb-6" />
      </section>

      {/* What it makes today, and the proof. */}
      <section className="flex flex-col pt-16 md:h-svh md:min-h-[660px] md:pt-6">
        <Lede className="px-5 md:px-6">
          <h2 className={H2}>Small on purpose.</h2>
          <p className={LEAD}>Light-up boards that come out right. It says plainly what it can’t do yet.</p>
        </Lede>
        {/* Tops aligned: the device is only as tall as what it says; the sheet takes what it needs. */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] items-start gap-5 px-5 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)] md:px-6 md:pb-6">
          <LimitsDevice />
          <ProofSheet />
        </div>
      </section>

      <Start />

      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-ink/10 px-5 py-5 md:px-6">
        <Engraved>Napkin · from an idea to a real thing</Engraved>
        <Engraved>Mikael Endale · built with Gemini 4 for JustBuildLah</Engraved>
      </footer>
    </div>
  )
}

/** A section's opening: the heading on the paper side, the words on the device side, as the app's two columns. */
function Lede({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-3 pb-5 md:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] md:items-end md:gap-5', className)}>{children}</div>
}

/** The close: a fresh sheet, like the app's first screen. */
function Start() {
  const [ref, inView] = useInView<HTMLDivElement>(0.5, true)
  return (
    <section className="px-5 pt-16 pb-5 md:px-6 md:pt-6 md:pb-6">
      <Sheet className="flex min-h-[420px] flex-col p-8 md:min-h-[60svh] md:p-12">
        <div ref={ref} className="flex flex-1 flex-col-reverse items-start justify-center gap-10 md:flex-row md:items-center md:justify-between">
          <div className="grid gap-7">
            <h2 className={H2}>Your turn. Draw it on a napkin.</h2>
            <p className={LEAD}>One photo of a drawing is enough. No electronics knowledge needed.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="lg" asChild>
                <a href={APP_URL}>Open Napkin</a>
              </Button>
              <GithubLink className="h-12" />
            </div>
          </div>
          <Mascot size={240} mood={inView ? 'done' : 'idle'} title="Napkin" className="max-md:size-[160px]! md:mr-10" />
        </div>
      </Sheet>
    </section>
  )
}
