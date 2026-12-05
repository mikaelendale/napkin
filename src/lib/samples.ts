// The samples behind "Try a sample": the 3 hero doodles (docs/PLAN.md: cat, robot, heart) and 3 real photos.
// To swap in a real photo, drop cat.jpg / robot.png / heart.jpeg (any of png, jpg, jpeg, webp) into samples/hero/,
// delete the old one, then refresh its saved run: pnpm exec tsx --env-file=.env.local samples/hero/make-runs.ts
const photos = import.meta.glob('../../samples/hero/*.{png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>
const runs = import.meta.glob('../../samples/hero/*.run.json', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>

const base = (p: string) => p.split('/').pop()!.split('.')[0].toLowerCase()
const byId = (files: Record<string, string>) => new Map(Object.entries(files).map(([p, url]) => [base(p), url]))
const photoUrls = byId(photos)
const runUrls = byId(runs)

export type Sample = { id: string; label: string; note: string; url: string; runUrl?: string }

const HEROES = [
  { id: 'cat', label: 'Cat', note: 'eyes glow pink, press nose' },
  { id: 'robot', label: 'Robot', note: 'eyes always on, antenna on press' },
  { id: 'heart', label: 'Heart', note: 'flip to light' },
  // Real phone photos from the hackathon table.
  { id: 'rocket', label: 'Rocket', note: 'green window, red wings, orange flames' },
  { id: 'focus', label: 'Focus sign', note: 'red lights, on/off switch' },
  { id: 'remote', label: 'Remote', note: 'yellow LEDs, hold to light' },
]

export const SAMPLES: Sample[] = HEROES.flatMap((h) => {
  const url = photoUrls.get(h.id)
  return url ? [{ ...h, url, runUrl: runUrls.get(h.id) }] : []
})
