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
- art: a few confident lines that finish the character (eyes, a smile, a filament, panel lines). Crude boxes, clutter, lines crossing lights or running off the edge, or a copy of the scribbles cost points. Missing art that the product obviously needs costs points.
- parts: lights where the product glows, spaced evenly and balanced; the control placed sensibly; nothing crammed against the edge.
- score: overall. 9 to 10 means a designer would ship it as it is. 7 to 8 is good with small flaws. 6 or less needs another round.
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

/** One plain line for the work log and the round's note: "6/10 · ears too small". */
export const verdictLine = (v: Verdict) => `${v.score}/10${v.fixes[0] ? ` · ${v.fixes[0]}` : ' · ready'}`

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
    return parsed.success ? { ...parsed.data, fixes: parsed.data.fixes.slice(0, 3) } : undefined
  } catch (err) {
    console.error('[critic] no verdict:', err instanceof Error ? err.message : err)
    return undefined
  }
}

/** The critic's part of the report the designer reads with the picture. */
export function verdictReport(v: Verdict): string {
  const fixes = v.fixes.length ? v.fixes.map((f) => `  - ${f}`).join('\n') : '  - none'
  return `Critic (fresh eyes, out of 10): silhouette ${v.silhouette}, art ${v.art}, parts ${v.parts}. Overall ${v.score}/10.\nCritic's fixes:\n${fixes}`
}
