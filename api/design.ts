// POST /api/design  body: DesignInput (JSON)  ->  NDJSON stream of DesignEvent, one per line.
// DESIGNER env picks fake | mastra | direct (designers/index.ts).
import type { DesignEvent, DesignInput } from '../core/designer.js'
import { pickDesigner } from '../designers/index.js'

export const maxDuration = 60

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
        send({ type: 'error', message: err instanceof Error ? err.message : String(err) })
      }
      controller.close()
    },
  })
  return new Response(body, {
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  })
}
