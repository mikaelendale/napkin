// The board drafts on the Understand screen: each round the agent drew (render_board), what the critic scored it and
// its main fix, and a "Drawing round N" tile while the next one is being made. The newest round is outlined in blue;
// older ones step back. Pure presentation.
import { Engraved } from '@/components/brand/materials'
import { DotLoader } from '@/components/brand/understand-console'
import type { DesignRound } from '@/lib/live-events'
import { cn } from '@/lib/utils'

/** "7/10 · make the ears taller" → score 7, fix "make the ears taller". "ready" means the critic had no fixes. */
function parseNote(note?: string): { score?: number; fix?: string } {
  const m = note && /^(\d+)\/10(?: · (.*))?$/.exec(note)
  if (!m) return { fix: note }
  const fix = m[2] === 'ready' ? undefined : m[2]
  return { score: Number(m[1]), fix }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type Props = {
  rounds: DesignRound[]
  /** The round being drawn right now, if any (render_board is running). */
  drawing?: number
}

export function DesignRounds({ rounds, drawing }: Props) {
  const newest = rounds.at(-1)?.round
  const tiles = rounds.length + (drawing ? 1 : 0)
  if (tiles === 0) return null
  return (
    <section aria-label="Board drafts" className="animate-in fade-in grid gap-3 border-t border-white/10 pt-4 duration-300">
      <div className="flex items-baseline justify-between gap-3">
        <Engraved onScreen>Board drafts</Engraved>
        {rounds.some((r) => parseNote(r.note).score !== undefined) && <Engraved onScreen>Critic, out of 10</Engraved>}
      </div>
      <ol className="grid grid-cols-[repeat(3,minmax(0,8.5rem))] gap-4">
        {rounds.map((r) => {
          const { score, fix } = parseNote(r.note)
          const isNewest = r.round === newest && !drawing
          return (
            <li
              key={r.round}
              className={cn(
                'animate-in fade-in zoom-in-95 grid content-start gap-2 duration-300 [animation-fill-mode:both] motion-reduce:animate-none',
                !isNewest && 'opacity-55 transition-opacity duration-300',
              )}
            >
              <img
                src={r.image}
                alt={`Board draft, round ${r.round}`}
                className={cn('aspect-square w-full rounded-[8px] object-cover', isNewest ? 'ring-1 ring-blue' : 'ring-1 ring-white/10')}
              />
              <div className="flex items-baseline justify-between gap-1.5 font-mono text-[10px] whitespace-nowrap tabular-nums sm:text-[11px]">
                <span className="text-screen-dim">Round {r.round}</span>
                {score !== undefined && <span className={score >= 7 ? 'text-screen-fg' : 'text-screen-dim'}>{score}/10</span>}
              </div>
              <p className="line-clamp-2 text-xs leading-snug text-screen-dim">{fix ? cap(fix) : score !== undefined ? 'Ready to build' : ''}</p>
            </li>
          )
        })}
        {drawing && (
          <li className="grid content-start gap-2">
            <div className="grid aspect-square w-full place-items-center rounded-[8px] border border-dashed border-white/20 text-screen-dim">
              <DotLoader className="scale-150" />
            </div>
            <span className="font-mono text-[10px] whitespace-nowrap text-screen-dim sm:text-[11px]">Drawing round {drawing}</span>
          </li>
        )}
      </ol>
    </section>
  )
}
