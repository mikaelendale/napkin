// Smoke test: one @google/genai structured-output call on gemini-4-hydrogen
// with the same photo and schema as smoke-mastra.ts, for a timing comparison.
// Run: GOOGLE_GENERATIVE_AI_API_KEY=... pnpm exec tsx scripts/smoke-direct.ts [image]
import { readFileSync } from 'node:fs'
import { GoogleGenAI } from '@google/genai'
import { z } from 'zod/v4'

const imagePath = process.argv[2] ?? 'samples/test-cat.png'

const box = z.array(z.number()).length(4).describe('[ymin, xmin, ymax, xmax] scaled 0 to 1000')
const Spec = z.object({
  landmarks: z.array(z.object({ label: z.string(), box_2d: box })),
  lights: z.array(z.object({ at: z.string().describe('landmark label'), color: z.enum(['red', 'orange', 'yellow', 'green']) })),
  trigger: z.enum(['always', 'press', 'toggle']),
})

const ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY })

const t0 = performance.now()
try {
  const res = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'image/png', data: readFileSync(imagePath).toString('base64') } },
          { text: 'Turn this doodle into a badge design.' },
        ],
      },
    ],
    config: {
      systemInstruction:
        'You read doodles for a light-up badge maker. Find the drawn features (landmarks) with bounding boxes as [ymin, xmin, ymax, xmax] scaled 0 to 1000. Put lights where the handwritten note asks. Supported colours: red, orange, yellow, green; pink becomes red.',
      responseMimeType: 'application/json',
      responseJsonSchema: z.toJSONSchema(Spec),
    },
  })
  const ms = Math.round(performance.now() - t0)
  const parsed = Spec.safeParse(JSON.parse(res.text ?? 'null'))
  console.log('VALID', parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues))
  console.log('OBJECT', JSON.stringify(parsed.success ? parsed.data : res.text))
  console.log('USAGE', JSON.stringify(res.usageMetadata))
  console.log('WALL_MS', ms)
} catch (err) {
  console.log('FAILED after', Math.round(performance.now() - t0), 'ms')
  console.error(err)
  process.exit(1)
}
