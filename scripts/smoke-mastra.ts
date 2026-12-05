// Smoke test: Mastra Agent on gemini-4-hydrogen with a base64 photo,
// structured output and one tool together.
// Run: GOOGLE_GENERATIVE_AI_API_KEY=... pnpm exec tsx scripts/smoke-mastra.ts [image] [--data-url]
import { readFileSync } from 'node:fs'
import { Agent } from '@mastra/core/agent'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod/v4'

const imagePath = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'samples/test-cat.png'
const useDataUrl = process.argv.includes('--data-url')

const box = z.array(z.number()).length(4).describe('[ymin, xmin, ymax, xmax] scaled 0 to 1000')
const Spec = z.object({
  landmarks: z.array(z.object({ label: z.string(), box_2d: box })),
  lights: z.array(z.object({ at: z.string().describe('landmark label'), color: z.enum(['red', 'orange', 'yellow', 'green']) })),
  trigger: z.enum(['always', 'press', 'toggle']),
})

const toolCalls: unknown[] = []
const countLights = createTool({
  id: 'count_lights',
  description: 'Check a draft: returns how many lights it has and whether that is within the limit of 6. Call it once before answering.',
  inputSchema: z.object({ lights: z.array(z.object({ at: z.string(), color: z.string() })) }),
  outputSchema: z.object({ count: z.number(), ok: z.boolean() }),
  execute: async ({ lights }) => {
    toolCalls.push({ lights })
    return { count: lights.length, ok: lights.length <= 6 }
  },
})

const agent = new Agent({
  id: 'napkin-smoke',
  name: 'napkin-smoke',
  instructions:
    'You read doodles for a light-up badge maker. Find the drawn features (landmarks) with bounding boxes as [ymin, xmin, ymax, xmax] scaled 0 to 1000. Put lights where the handwritten note asks. Supported colours: red, orange, yellow, green; pink becomes red. Before answering, call count_lights once with your draft lights.',
  model: 'google/gemini-4-hydrogen',
  tools: { count_lights: countLights },
})

const b64 = readFileSync(imagePath).toString('base64')
const image = useDataUrl ? `data:image/png;base64,${b64}` : b64

const t0 = performance.now()
try {
  const res = await agent.generate(
    [
      {
        role: 'user',
        content: [
          { type: 'image', image, mimeType: 'image/png' },
          { type: 'text', text: 'Turn this doodle into a badge design.' },
        ],
      },
    ],
    {
      maxSteps: 6,
      structuredOutput: { schema: Spec, jsonPromptInjection: 'auto' },
    },
  )
  const ms = Math.round(performance.now() - t0)
  console.log('MODE', useDataUrl ? 'data-url' : 'base64')
  console.log('OBJECT', JSON.stringify(res.object, null, 1))
  console.log('STEPS', res.steps?.length)
  console.log('TOOL CALLS (executed)', JSON.stringify(toolCalls))
  console.log('TOOL CALLS (reported)', JSON.stringify(res.toolCalls?.map((c: any) => c.payload?.toolName ?? c.toolName)))
  console.log('USAGE', JSON.stringify(res.usage))
  console.log('WALL_MS', ms)
} catch (err) {
  console.log('FAILED after', Math.round(performance.now() - t0), 'ms')
  console.error(err)
  process.exit(1)
}
