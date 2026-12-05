// GET /api/health: is the server up, which designer, is the key set.
export function GET(): Response {
  return Response.json({
    ok: true,
    designer: process.env.DESIGNER ?? 'fake',
    model: process.env.GEMINI_MODEL ?? 'gemini-4-hydrogen',
    key: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
  })
}
