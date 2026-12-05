// One design round: a draft plan is checked, compiled and drawn (core/render.ts), and comes back as a plain report
// plus two pictures: the photo beside the board for the model to judge (render_board's result), and a small
// board-only preview for the app. Shared by the Mastra designer, the fake designer and the scripts.
import { checkDesign } from '../core/check.js'
import { compile } from '../core/compile.js'
import { boardSvg, roundSvg, SCALE_BAR_MM } from '../core/render.js'
import { IntentSpec } from '../core/schema.js'
import { designedArtLines, designedShape } from '../core/shape.js'
import { onPhoto, tiltOf } from '../core/tilt.js'
import type { CircuitVerdict, Verdict } from './critic.js'
import { svgToPng, toBase64 } from './render-png.js'

/** Renders one design may have before it must accept one. */
export const MAX_ROUNDS = 3
/** The app's preview stays under this (the event goes down the NDJSON stream). */
const PREVIEW_MAX_BYTES = 60_000

export type Round = {
  round: number
  /** The plan, when it parsed. */
  spec?: IntentSpec
  /** The plan passes check_design. */
  ok: boolean
  errors: string[]
  warnings: string[]
  /** What the model reads with the picture: sizes, fit, symmetry, art, problems. */
  report: string
  /** One plain line for the work log ("Board 50 x 46 mm, cut to the design, everything fits"). */
  summary: string
  /** Photo and board side by side, PNG base64, for the model. */
  png?: string
  /** The board alone, PNG data URL, for the app. */
  preview?: string
  /** What the model said was wrong with the round before (its reason for this one). */
  review?: string
  /** The critic agent's scores and fixes for this round's picture. */
  critic?: Verdict | CircuitVerdict
  /** A circuit round (build_circuit): the drawn schematic built as its real circuit. */
  kind?: 'board' | 'circuit'
}

const pct = (n: number) => `${Math.round(n * 100)}%`
const mm = (n: number) => (Math.round(n * 10) / 10).toString()
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export async function renderRound(
  draft: unknown,
  ctx: { image?: string; aspect?: number; round: number; review?: string; pictures?: boolean },
): Promise<Round> {
  const { round } = ctx
  const aspect = ctx.aspect ?? 1
  const base = { round, ...(ctx.review ? { review: ctx.review } : {}) }
  const check = checkDesign(draft, { imageAspect: aspect })
  const parsed = IntentSpec.safeParse(draft)
  if (!parsed.success) {
    return {
      ...base,
      ok: false,
      errors: check.errors,
      warnings: check.warnings,
      report: `Round ${round}: the plan doesn't match the IntentSpec schema, so nothing was drawn.\n${check.errors.map((e) => `- ${e}`).join('\n')}`,
      summary: 'The plan has format errors',
    }
  }
  const spec = parsed.data
  let compiled: ReturnType<typeof compile>
  try {
    compiled = compile(spec, { imageAspect: aspect })
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return {
      ...base,
      spec,
      ok: false,
      errors: [...check.errors, `The parts couldn't be placed: ${why}. Make the main body bigger and rounder.`],
      warnings: check.warnings,
      report: `Round ${round}: the parts couldn't be placed (${why}), so nothing was drawn. Make the main body bigger and rounder.`,
      summary: "The parts don't fit",
    }
  }

  const { board, parts } = compiled.netlist
  const shape = designedShape(spec.design, aspect)
  const lines: string[] = []
  const cutToDesign = compiled.cut?.source === 'design'
  const grew = (board.scale ?? 1) > 1.01
  lines.push(
    `Board ${mm(board.width)} x ${mm(board.height)} mm, ${
      cutToDesign ? 'cut to your design' : spec.design ? `NOT cut to your design: ${compiled.cut?.reason ?? 'it could not be used'}` : 'a plain shape (no design given)'
    }${grew ? `, grown ${mm(board.scale ?? 1)}x so the coin cell fits` : ''}.`,
  )
  if (shape && cutToDesign) {
    lines.push(`Corners rounded to ${mm(shape.filletMm * (board.scale ?? 1))} mm. Left-right match ${pct(shape.symmetry)}${shape.axis !== undefined ? ' (mirrored)' : ''}.`)
    const tilt = tiltOf(spec.design)
    if (tilt) lines.push(`Drawn upright and turned ${Math.round(tilt)}° onto the drawing; the board itself is made upright.`)
    if (shape.axis === undefined && shape.symmetry < 0.85)
      lines.push(`Lopsided: the left and right halves match only ${pct(shape.symmetry)}. If the real product is symmetric, set mirror_x and draw only its left half.`)
    const lost = shape.partsKept.flatMap((k, i) => (k < 0.9 ? [`parts[${i}] ${pct(1 - k)} cut off`] : []))
    if (lost.length) lines.push(`Lost in joining and rounding: ${lost.join(', ')}.`)
  }
  const leds = parts.filter((p) => p.kind === 'led').length
  const buttons = parts.filter((p) => p.layer === 'top' && p.kind === 'pushbutton').length
  const switches = parts.filter((p) => p.layer === 'top' && p.kind === 'slide_switch').length
  const moved = compiled.netlist.nudged.filter((r) => !r.startsWith('R')).length
  lines.push(
    `Front: ${plural(leds, 'light')}${buttons ? `, ${plural(buttons, 'button')}` : ''}${switches ? `, ${plural(switches, 'switch')}`.replace('switchs', 'switches') : ''}; coin cell and on/off switch on the back (dashed). Everything fits${moved ? `; ${plural(moved, 'part')} moved to fit` : ''}.`,
  )
  const art = compiled.netlist.art
  if (art && art.drawnMm > 0) {
    const printed = art.printedMm / art.drawnMm
    lines.push(`Art: ${pct(Math.min(1, printed))} printed${printed < 0.97 ? '; the rest is under a part or within 1.5 mm of the edge' : ''}.`)
  } else if (spec.design) lines.push('Art: none printed.')
  if (check.errors.length) lines.push(`Rule problems (fix these):\n${check.errors.map((e) => `- ${e}`).join('\n')}`)
  else lines.push(`Rules: all pass${check.warnings.length ? ` (${plural(check.warnings.length, 'warning')}: ${check.warnings.join(' ')})` : ''}.`)

  let png: string | undefined
  let preview: string | undefined
  if (ctx.pictures !== false) {
    const photo =
      ctx.image && shape
        ? {
            dataUrl: ctx.image.startsWith('data:') ? ctx.image : `data:image/jpeg;base64,${ctx.image}`,
            aspect,
            edge: onPhoto(shape.photo, spec.design, aspect),
            art: designedArtLines(spec.design, aspect).map((l) => onPhoto(l, spec.design, aspect)),
          }
        : undefined
    const [model, small] = await Promise.all([svgToPng(roundSvg(compiled.netlist, photo)), svgToPng(boardSvg(compiled.netlist, 320))])
    if (model) png = toBase64(model)
    if (small) {
      let bytes = small
      if (bytes.length > PREVIEW_MAX_BYTES) bytes = (await svgToPng(boardSvg(compiled.netlist, 220))) ?? bytes
      if (bytes.length <= PREVIEW_MAX_BYTES) preview = `data:image/png;base64,${toBase64(bytes)}`
    }
  }
  const head = png
    ? `Round ${round} picture: left, your photo with the designed edge in blue; right, the board as it will be made (green board, white printed art, lights in their colours, dashed coin cell on the back). The bar under the board is ${SCALE_BAR_MM} mm.`
    : `Round ${round} (no picture this time).`
  const summary = check.errors.length
    ? `${plural(check.errors.length, 'problem')} to fix`
    : `Board ${mm(board.width)} x ${mm(board.height)} mm${cutToDesign ? ', cut to the design' : ''}, everything fits`
  return { ...base, spec, ok: check.ok, errors: check.errors, warnings: check.warnings, report: [head, ...lines].join('\n'), summary, ...(png ? { png } : {}), ...(preview ? { preview } : {}) }
}
