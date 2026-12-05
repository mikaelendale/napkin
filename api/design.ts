// POST /api/design  body: DesignInput (JSON)  ->  NDJSON stream of DesignEvent, one per line.
// DESIGNER env picks fake | mastra | direct (designers/index.ts).
import type { DesignEvent, DesignInput } from '../core/designer.js'
import { pickDesigner } from '../designers/index.js'
import { toDesignError } from '../designers/shared.js'

// The Mastra designer draws up to 3 rounds (designers/mastra.ts ROUNDS_DEADLINE_MS is 100 s).
export const maxDuration = 120

export async function POST(request: Request): Promise<Response> {
  let input: DesignInput
  try {
    input = (await request.json()) as DesignInput
  } catch {
    return Response.json({ error: 'Body must be JSON: { image?, text?, current? }' }, { status: 400 })
  }
  const designer = pickDesigner()
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: DesignEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + '\n'))
      try {
        for await (const event of designer.run(input)) send(event)
      } catch (err) {
        // One plain sentence for the UI; the raw error stays in the server log.
        const e = toDesignError(err)
        if (e.kind !== 'input') console.error('[api/design]', e.kind, e.cause ?? err)
        send({ type: 'error', message: e.message })
      }
      controller.close()
    },
  })
  return new Response(body, {
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  })
}
