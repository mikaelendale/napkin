// POST /api/design  body: DesignInput (JSON)  ->  NDJSON stream of DesignEvent, one per line.
import type { DesignEvent, DesignInput } from '../core/designer.js'
import { pickDesigner } from '../designers/index.js'

export const config = { maxDuration: 60 }

export async function POST(request: Request): Promise<Response> {
  const input = (await request.json()) as DesignInput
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
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } })
}
