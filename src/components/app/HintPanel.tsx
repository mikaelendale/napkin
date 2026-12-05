// Draw step, right: the studio. A real board Napkin made from the cat sample, the drawing it came from, and a strip
// of what any board can do (docs/DESIGN.md, reference: /?dev=look&stage=draw).
import { COLORS } from '../../../core/schema.js'
import { Device, Engraved, LedLens, Readout, Screen, Studio } from '@/components/brand/materials'
import { SAMPLES } from '@/lib/samples'

const cat = SAMPLES.find((s) => s.id === 'cat')

export function HintPanel() {
  return (
    <Studio className="flex min-h-[560px] flex-col md:min-h-0">
      <div className="flex items-start justify-between gap-4 p-5">
        <Engraved>What you get</Engraved>
        {cat && (
          <figure className="flex items-center gap-3">
            <figcaption className="text-right text-xs leading-snug text-ink/60">
              Made from
              <br />
              this drawing
            </figcaption>
            <img
              src={cat.url}
              alt="The cat drawing this board came from"
              className="mat-sheet size-14 rotate-[-3deg] p-1 mix-blend-multiply lg:size-16"
            />
          </figure>
        )}
      </div>

      {/* The board takes whatever height is left; the absolute box gives the image a definite height to fit into. */}
      <div className="relative h-[300px] md:h-auto md:min-h-0 md:flex-1">
        <div className="absolute inset-0 flex items-center justify-center px-6 pb-1 md:px-8">
          <img
            src="/hero-board.webp"
            alt="The cat drawing as a real circuit board: cat-shaped, two red lights for eyes and a button for a nose"
            width={1000}
            height={998}
            className="h-auto max-h-full w-auto max-w-[min(100%,520px)] object-contain drop-shadow-[0_28px_30px_rgb(23_23_23/0.28)]"
          />
        </div>
      </div>

      <Device className="m-3 mt-2 flex flex-col gap-2.5 rounded-[18px] p-2.5 sm:m-4 sm:mt-2">
        <Screen className="grid grid-cols-3 gap-4 rounded-[9px] px-5 pt-5 pb-4 sm:gap-6 sm:px-6 sm:pt-6 sm:pb-5 [&_.engraved]:leading-[1.35]">
          <Readout value="6" label="Lights at most" size="lg" />
          <Readout value="4" label="Colours" size="lg" />
          <Readout value="3" label="Ways to light" size="lg" />
        </Screen>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-2.5 pb-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {COLORS.map((c) => (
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
