// Plain-English summary of an IntentSpec for the Understand step. Pure, no AI.
// Written for a judge reading it in two seconds: "2 red lights in the eyes. They light while you press the nose."
import type { Group, IntentSpec, Landmark, LedColor, Light } from './schema.js'

export type Summary = {
  /** One or two sentences. A single group reads in full; 2+ groups get a count line ("3 lights: 2 always on, 1 while you press the mouth."). */
  headline: string
  /** Details under the headline: one sentence per group when there are 2 or more groups, then the back line (coin cell and on/off switch). */
  lines: string[]
  /** spec.notes, as written. */
  notes: string[]
  /** "Tail wags: Napkin can't make parts move." */
  unsupported: string[]
}

export const BACK_LINE = 'Coin cell and on/off switch on the back.'
/** When the drawing has a battery (spec.power_at), the coin cell goes behind it. */
export const BACK_LINE_DRAWN = 'Coin cell on the back, behind the battery you drew, with an on/off switch.'

const backLine = (spec: IntentSpec) => (spec.power_at ? BACK_LINE_DRAWN : BACK_LINE)

export function summarize(spec: IntentSpec): Summary {
  if (spec.circuit) {
    const parts = spec.circuit.parts
    const list = parts.map((p) => `${p.ref}${p.value ? ` ${p.value}` : ''} ${p.kind}`).join(', ')
    return {
      headline: endWithStop(spec.circuit.summary.trim() || capitalise(spec.circuit.title)),
      lines: parts.length ? [`${parts.length} part${parts.length === 1 ? '' : 's'}: ${list}.`] : [],
      notes: [...spec.notes],
      unsupported: spec.unsupported.map((u) => `${capitalise(clean(u.ask))}: ${endWithStop(u.reason.trim())}`),
    }
  }
  const labels = new Map(spec.landmarks.map((l: Landmark) => [l.id, clean(l.label)]))
  const groups = spec.groups
    .map((g) => ({ group: g, lights: spec.lights.filter((l) => l.group === g.id) }))
    .filter((g) => g.lights.length > 0)

  const sentences = groups.map(({ group, lights }) => groupSentence(group, lights, labels))

  const back = backLine(spec)
  let headline: string
  let lines: string[]
  if (groups.length === 0) {
    headline = 'No lights yet.'
    lines = [back]
  } else if (groups.length === 1) {
    headline = sentences[0]
    lines = [back]
  } else {
    const total = groups.reduce((n, g) => n + g.lights.length, 0)
    const clauses = groups.map(({ group, lights }) => `${lights.length} ${triggerClause(group, labels)}`)
    headline = `${total} lights: ${joinList(clauses, false)}.`
    lines = [...sentences, back]
  }

  return {
    headline,
    lines,
    notes: [...spec.notes],
    unsupported: spec.unsupported.map((u) => `${capitalise(clean(u.ask))}: ${endWithStop(u.reason.trim())}`),
  }
}

// --- sentences ------------------------------------------------------------

function groupSentence(group: Group, lights: Light[], labels: Map<string, string>): string {
  const what = capitalise(lightsPhrase(lights, labels))
  const one = lights.length === 1
  const ctrl = controlLabel(group, labels)
  switch (group.trigger) {
    case 'always':
      return `${what}, always on.`
    case 'press':
      return `${what}. ${one ? 'It lights' : 'They light'} while you press ${ctrl}.`
    case 'toggle':
      return `${what}. ${one ? 'It lights' : 'They light'} when you ${flipPhrase(ctrl)}.`
  }
}

/** Short form for the multi-group headline: "always on", "while you press the mouth". */
function triggerClause(group: Group, labels: Map<string, string>): string {
  const ctrl = controlLabel(group, labels)
  switch (group.trigger) {
    case 'always':
      return 'always on'
    case 'press':
      return `while you press ${ctrl}`
    case 'toggle':
      return `when you ${flipPhrase(ctrl)}`
  }
}

/** "flip the switch on the stem", but "flip the switch" when the landmark already is a switch (no "switch on the switch"). */
function flipPhrase(ctrl: string): string {
  return /\b(switch|lever|toggle)\b/i.test(ctrl) ? `flip ${ctrl}` : `flip the switch on ${ctrl}`
}

function controlLabel(group: Group, labels: Map<string, string>): string {
  const label = group.control_at ? labels.get(group.control_at) : undefined
  return label ? withArticle(label) : group.trigger === 'toggle' ? 'the board' : 'the button'
}

/** "2 red lights in the eyes", or per colour: "a red light in the left eye and a green light in the right eye". */
function lightsPhrase(lights: Light[], labels: Map<string, string>): string {
  const byColor = new Map<LedColor, string[]>()
  for (const l of lights) {
    const list = byColor.get(l.color) ?? []
    list.push(labels.get(l.at) ?? l.at.replace(/_/g, ' '))
    byColor.set(l.color, list)
  }
  const parts = [...byColor].map(([color, places]) => `${countLights(places.length, color)} in ${placesPhrase(places)}`)
  return joinList(parts)
}

function countLights(n: number, color: LedColor): string {
  return n === 1 ? `${/^[aeiou]/.test(color) ? 'an' : 'a'} ${color} light` : `${n} ${color} lights`
}

// --- places ---------------------------------------------------------------

const SIDE = /^(left|right)\s+/
const NUMBER = /\s+\d+$/

/** ["left eye", "right eye", "nose"] -> "the eyes and the nose"; ["petal 1".."petal 5"] -> "the petals". */
export function placesPhrase(labels: string[]): string {
  const bases = new Map<string, string[]>()
  for (const label of labels) {
    const base = label.replace(SIDE, '').replace(NUMBER, '')
    const list = bases.get(base) ?? []
    list.push(label)
    bases.set(base, list)
  }
  const phrases = [...bases].map(([base, members]) => {
    const distinct = new Set(members)
    if (members.length > 1 && distinct.size === members.length && base) return `the ${pluralise(base)}`
    return joinList([...distinct].map(withArticle))
  })
  return joinList(phrases)
}

const IRREGULAR: Record<string, string> = {
  tooth: 'teeth',
  foot: 'feet',
  leaf: 'leaves',
  mouse: 'mice',
  goose: 'geese',
  child: 'children',
  person: 'people',
  half: 'halves',
  knife: 'knives',
  wolf: 'wolves',
}

/** Pluralises the last word: "antenna tip" -> "antenna tips", "tooth" -> "teeth". */
export function pluralise(phrase: string): string {
  const words = phrase.split(' ')
  const last = words.pop() ?? ''
  let plural: string
  if (IRREGULAR[last]) plural = IRREGULAR[last]
  else if (/(s|x|z|ch|sh)$/.test(last)) plural = `${last}es`
  else if (/[^aeiou]y$/.test(last)) plural = `${last.slice(0, -1)}ies`
  else plural = `${last}s`
  return [...words, plural].join(' ')
}

/** "nose" -> "the nose"; "tooth 4" -> "tooth 4"; "the stem" stays. */
function withArticle(label: string): string {
  if (/^(the|a|an|his|her|its|my|your)\s/.test(label) || /\d$/.test(label)) return label
  return `the ${label}`
}

// --- text helpers ---------------------------------------------------------

function clean(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function endWithStop(s: string): string {
  return /[.!?]$/.test(s) ? s : `${s}.`
}

/** "a", "a and b", "a, b and c". With `and` false: "a, b, c". */
function joinList(items: string[], and = true): string {
  if (items.length <= 1) return items[0] ?? ''
  if (!and) return items.join(', ')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
