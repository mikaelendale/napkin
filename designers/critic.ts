// The critic: a second Mastra agent with fresh eyes. It sees only the round's picture (the photo beside the board as
// it will be made) and the product the designer meant, scores it against the design rubric and names the fixes.
// The designer can't accept its own round until the critic scores it CRITIC_PASS or better (or the renders run out),
// so round 1 is never waved through.
import { Agent } from '@mastra/core/agent'
import { z } from 'zod/v4'
import { MODEL } from './shared.js'

/** The score a round needs before accept_design takes it, while renders are left. */
export const CRITIC_PASS = 7
/** The critic is a check, not the main event: past this, the round goes on without a verdict. */
const CRITIC_TIMEOUT_MS = 20_000

export const Verdict = z.object({
  silhouette: z.number().int().min(1).max(10).describe('does the green shape alone read as the product, with clean curves and good proportions'),
  structure: z
    .number()
    .int()
    .min(1)
    .max(10)
    .describe('is it built like the real thing: upright, symmetric where the real thing is, straight where it is straight, parts where they really go'),
  art: z.number().int().min(1).max(10).describe('do the white lines finish the character: few, confident, balanced, clear of the edge and the parts'),
  parts: z.number().int().min(1).max(10).describe('lights where the product glows, evenly spaced and balanced; the control where it makes sense'),
  score: z.number().int().min(1).max(10).describe('overall: would a product designer ship this board as it is'),
  // No max here: a fourth fix would fail the whole verdict (Mastra rejects output that breaks the schema). Trimmed below.
  fixes: z.array(z.string()).describe('up to 3 most important changes, each under 12 plain words, most important first; empty if it is ready'),
})
export type Verdict = z.infer<typeof Verdict>

const INSTRUCTIONS = `You are a strict product-design critic for Napkin, which turns hand drawings into small light-up circuit boards (badges and desk objects).
You get one picture: on the left, the user's drawing with the designer's board edge drawn over it in blue; on the right, the board as it will be made (green board, white printed art, lights in their colours, the black button or switch, the coin cell dashed on the back, a 10 mm scale bar).
Score it 1 to 10 on each line, then overall:
- silhouette: from the green shape alone, would a stranger name the product? A plain rectangle, circle or rounded rectangle scores 3 or less unless the product really is that plain shape. Lumps, dents, uneven sides, a lopsided outline on a symmetric product, features too small to read: all cost points.
- structure: is it built the way the real thing is built, not the way the sketch happened to be drawn? A hand drawing is never accurate: its lines wobble, its sides differ, it is drawn at a slant or turned on the page. The board must not copy any of that. Check the physics of the product: it stands upright (a rocket points up, a house sits on its base, a robot stands on its feet); a product that is symmetric in real life (a rocket, a robot, a face, a bulb, a car seen from the front, a heart) is exactly mirrored; what is straight in real life (a rocket body, a building's walls) is straight; repeated parts (fins, legs, wheels, windows) are the same size and evenly spaced; parts sit where they really go (fins at the base, a nose cone on top, wheels on the ground). A board that is turned or slanted like the photo, lopsided, lumpy or wobbly scores 3 or less on structure.
- art: a few confident lines that finish the character (eyes, a smile, a filament, panel lines). Crude boxes, clutter, lines crossing lights or running off the edge, or a copy of the scribbles cost points. Missing art that the product obviously needs costs points.
- parts: lights where the product glows, spaced evenly and balanced; the control placed sensibly; nothing crammed against the edge.
- score: overall. 9 to 10 means a designer would ship it as it is. 7 to 8 is good with small flaws. 6 or less needs another round. The overall score is never more than structure + 1: a lumpy, lopsided or slanted board is not good, however well it reads.
The board must come from this drawing: a stock object the drawing doesn't show (a computer or a gadget for a plain circuit sketch) scores 4 or less overall, whatever its polish; say what in the drawing it should be built from instead.
Be honest and specific; most first attempts score 4 to 6. fixes: the changes that would raise the score most, in plain words a designer can act on ("make the ears twice as tall", "space the four lights evenly", "draw the keyboard as three rows of short lines").`

const critics = new Map<string, Agent>()
function getCritic(apiKey: string): Agent {
  let a = critics.get(apiKey)
  if (!a) {
    a = new Agent({ id: 'napkin-critic', name: 'Napkin critic', instructions: INSTRUCTIONS, model: { id: `google/${MODEL}` as const, apiKey } })
    critics.set(apiKey, a)
  }
  return a
}

/** A circuit round's verdict: does the built circuit match the drawn one, and is the board sound. */
export const CircuitVerdict = z.object({
  parts: z.number().int().min(1).max(10).describe('every drawn part is there, of the right kind, with its value'),
  wiring: z.number().int().min(1).max(10).describe('every connection matches the drawing, polarity included'),
  board: z.number().int().min(1).max(10).describe('the PCB: parts sensibly placed, every connection routed, nothing crammed'),
  score: z.number().int().min(1).max(10).describe('overall: would an engineer order this board for the drawn circuit'),
  fixes: z.array(z.string()).describe('up to 3 most important changes, each under 14 plain words naming the part ("D1 is reversed"); empty if it is right'),
})
export type CircuitVerdict = z.infer<typeof CircuitVerdict>

const CIRCUIT_INSTRUCTIONS = `You are a strict electronics engineer checking that a circuit was built exactly as drawn.
You get three pictures: 1) the drawing (a schematic or a wiring sketch, maybe with handwriting); 2) the schematic of the circuit as built; 3) its PCB, top view.
Compare 1 and 2 part by part and wire by wire:
- parts: every drawn part is in the build, of the right kind and value (R1 1k, C1 10uF, an NPN where an NPN is drawn). A lamp built as an LED with a resistor, or an off-board part (motor, speaker) built as a 2-pin header, is correct. Missing, extra or wrong parts cost points.
- wiring: trace each wire of the drawing and check the same pins are joined in the build. Polarity of batteries, LEDs, diodes, electrolytic capacitors and transistor pins must match. A short, an open, or a reversed part scores 4 or less.
- board: every connection routed, parts not crammed, a sensible size.
- score: overall. 9 to 10: order it as it is. 7 to 8: right circuit, small flaws. 6 or less: the circuit is not the drawn one yet.
A schematic laid out differently from the drawing is fine; only the parts and connections matter.
For a very large drawing, judge the section that was built and say so; don't fail it for leaving the rest out when a note says so.
fixes: the changes that matter most, naming parts and pins ("D1 is reversed: anode to R3", "add C2 100n from pin 5 to GND").`

/** One plain line for the work log and the round's note: "6/10 · ears too small". */
export const verdictLine = (v: { score: number; fixes: string[] }) => `${v.score}/10${v.fixes[0] ? ` · ${v.fixes[0]}` : ' · ready'}`

/** The critic's verdict on one round, or undefined if it failed or took too long (the round goes on without it). */
export async function critique(apiKey: string, png: string, intent: string | undefined, signal?: AbortSignal): Promise<Verdict | undefined> {
  const timeout = AbortSignal.timeout(CRITIC_TIMEOUT_MS)
  try {
    const res = await getCritic(apiKey).generate(
      [
        {
          role: 'user',
          content: [
            { type: 'image', image: png, mimeType: 'image/png' },
            { type: 'text', text: `The designer meant: ${intent?.trim() || 'not stated'}. Score this round.` },
          ],
        },
      ] as never,
      {
        structuredOutput: { schema: Verdict, jsonPromptInjection: 'auto' },
        abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low' } } },
      } as never,
    )
    const parsed = Verdict.safeParse((res as { object?: unknown }).object)
    // A structurally wrong board (slanted, lopsided, lumpy) can't pass on looks: the cap is the rubric's, kept here too.
    return parsed.success ? { ...parsed.data, score: Math.min(parsed.data.score, parsed.data.structure + 1), fixes: parsed.data.fixes.slice(0, 3) } : undefined
  } catch (err) {
    console.error('[critic] no verdict:', err instanceof Error ? err.message : err)
    return undefined
  }
}

const circuitCritics = new Map<string, Agent>()
function getCircuitCritic(apiKey: string): Agent {
  let a = circuitCritics.get(apiKey)
  if (!a) {
    a = new Agent({ id: 'napkin-circuit-critic', name: 'Napkin circuit critic', instructions: CIRCUIT_INSTRUCTIONS, model: { id: `google/${MODEL}` as const, apiKey } })
    circuitCritics.set(apiKey, a)
  }
  return a
}

/**
 * The circuit critic's verdict on one built round: the drawing, the built schematic and the PCB, side by side in its
 * eyes. Undefined if it failed or took too long (the round goes on without it).
 */
export async function critiqueCircuit(
  apiKey: string,
  pictures: { photo: { base64: string; mimeType: string }; schematic: string; pcb?: string },
  title: string,
  signal?: AbortSignal,
): Promise<CircuitVerdict | undefined> {
  const timeout = AbortSignal.timeout(CRITIC_TIMEOUT_MS)
  try {
    const res = await getCircuitCritic(apiKey).generate(
      [
        {
          role: 'user',
          content: [
            { type: 'text', text: '1) The drawing:' },
            { type: 'image', image: pictures.photo.base64, mimeType: pictures.photo.mimeType },
            { type: 'text', text: '2) The schematic as built:' },
            { type: 'image', image: pictures.schematic, mimeType: 'image/png' },
            ...(pictures.pcb ? [{ type: 'text', text: '3) The PCB:' }, { type: 'image', image: pictures.pcb, mimeType: 'image/png' }] : []),
            { type: 'text', text: `The builder calls it: ${title.trim() || 'not stated'}. Score this round.` },
          ],
        },
      ] as never,
      {
        structuredOutput: { schema: CircuitVerdict, jsonPromptInjection: 'auto' },
        abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low' } } },
      } as never,
    )
    const parsed = CircuitVerdict.safeParse((res as { object?: unknown }).object)
    return parsed.success ? { ...parsed.data, fixes: parsed.data.fixes.slice(0, 3) } : undefined
  } catch (err) {
    console.error('[circuit critic] no verdict:', err instanceof Error ? err.message : err)
    return undefined
  }
}

/** The circuit critic's part of the report. */
export function circuitVerdictReport(v: CircuitVerdict): string {
  const fixes = v.fixes.length ? v.fixes.map((f) => `  - ${f}`).join('\n') : '  - none'
  return `Critic (fresh eyes, out of 10): parts ${v.parts}, wiring ${v.wiring}, board ${v.board}. Overall ${v.score}/10.\nCritic's fixes:\n${fixes}`
}

/** The critic's part of the report the designer reads with the picture. */
export function verdictReport(v: Verdict): string {
  const fixes = v.fixes.length ? v.fixes.map((f) => `  - ${f}`).join('\n') : '  - none'
  return `Critic (fresh eyes, out of 10): silhouette ${v.silhouette}, structure ${v.structure}, art ${v.art}, parts ${v.parts}. Overall ${v.score}/10.\nCritic's fixes:\n${fixes}`
}
