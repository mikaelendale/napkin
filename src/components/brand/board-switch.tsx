// A small hardware slide switch with an engraved label, for the Board step's "Cut to drawing" and "Print drawing".
// Off: a recessed aluminium slot. On: the slot goes ink and the cap slides right. No colour, no glow.
import { cn } from '@/lib/utils'

type Props = { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void; className?: string }

export function BoardSwitch({ label, on, disabled, onChange, className }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'group flex items-center gap-2 rounded-[6px] py-1 outline-none focus-visible:ring-2 focus-visible:ring-blue/50 focus-visible:ring-offset-2 focus-visible:ring-offset-alu-1 disabled:pointer-events-none disabled:opacity-45',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors duration-150',
          on
            ? 'bg-ink shadow-[inset_0_1px_2px_rgb(0_0_0/0.6),0_1px_0_rgb(255_255_255/0.7)]'
            : 'bg-alu-2 shadow-[inset_0_1px_2px_rgb(23_23_23/0.28),0_1px_0_rgb(255_255_255/0.7)]',
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] left-[2px] size-[14px] rounded-full bg-[linear-gradient(180deg,#fdfdfb,#e1e1dd)] shadow-[0_0_0_0.5px_rgb(23_23_23/0.3),0_1px_1.5px_rgb(23_23_23/0.3)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
            on && 'translate-x-[14px]',
          )}
        />
      </span>
      <span className={cn('engraved transition-colors', on ? 'text-ink/75' : 'group-hover:text-ink/70')}>{label}</span>
    </button>
  )
}
