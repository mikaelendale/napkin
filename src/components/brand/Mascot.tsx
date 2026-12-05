// The Napkin mascot: the brand icon (public/brand/napkin-icon.svg, the user's logo), alive.
// mood "reading": the agent or the builder is working. The eyes look across the drawing and the three sparks pulse
//   in turn. It is always shown next to words saying what is happening ("Reading your drawing").
// mood "done": the sparks pop once and the eyes blink.
// mood "idle": still.
import { useId, useMemo } from 'react'
import iconSvg from '@/assets/brand/napkin-icon.svg?raw'
import { cn } from '@/lib/utils'

export type MascotMood = 'idle' | 'reading' | 'done'

type Props = { size?: number; mood?: MascotMood; className?: string; title?: string }

/** Tag the parts that move, and make every id unique so two mascots on a page never share gradients. */
function prepare(svg: string, uid: string): string {
  return svg
    .replace(/<title>.*?<\/title>/, '')
    .replace(/ role="img" aria-label="Napkin"/, '')
    .replaceAll('nk-', `${uid}-`)
    .replaceAll('<rect x="518.5" y="541"', '<rect class="nk-eye" x="518.5" y="541"')
    .replaceAll('<rect x="684" y="541"', '<rect class="nk-eye" x="684" y="541"')
    .replaceAll('<path d="M596,608.6', '<path class="nk-smile" d="M596,608.6')
    .replaceAll('<path d="M756.3,268.6', '<path class="nk-spark nk-s1" d="M756.3,268.6')
    .replaceAll('<path d="M838.7,316.6', '<path class="nk-spark nk-s2" d="M838.7,316.6')
    .replaceAll('<path d="M830,398', '<path class="nk-spark nk-s3" d="M830,398')
}

export function Mascot({ size = 40, mood = 'idle', className, title }: Props) {
  const uid = 'nk' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const html = useMemo(() => prepare(iconSvg, uid), [uid])
  return (
    <span
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      data-mood={mood}
      className={cn('mascot inline-block shrink-0', className)}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
