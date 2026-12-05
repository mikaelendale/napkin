# Napkin

Draw a doodle with notes ("eyes glow", "press nose"); Gemini turns it into an IntentSpec; our code turns that into a light-up badge PCB.
Hackathon build: JustBuildLah, 5 Dec 2026. The full plan, phases and cut order are in `docs/PLAN.md`. Read it before starting a phase.

## Commands

- `pnpm dev`: app plus `/api/*` on one port (dev/api-plugin.ts runs the same handlers Vercel runs)
- `pnpm build`: type check, then production build. Run it before every deploy.
- `pnpm smoke:mastra [image]` / `pnpm smoke:direct [image]`: Gemini on a photo, default `samples/test-cat.png`
- `pnpm probe`: build each part alone with tscircuit and print pins and footprints (results in `docs/parts.md`)
- Deploy: `vercel --prod`. Env vars are already set on the Vercel project.

## Layout

| Path | What |
| --- | --- |
| `core/schema.ts` | IntentSpec zod schema, colours, triggers, limits. The contract. Change it only on purpose. |
| `core/designer.ts` | `Designer` interface and `DesignEvent`. The swap point between Mastra and direct. |
| `core/check.ts` | `checkDesign`: rules. The agent's `check_design` tool and the app both call it. Phase 1, Agent A. |
| `core/compile.ts` | IntentSpec to parts and wires to tscircuit code. Pure TS, no AI. Phase 1, Agent B. |
| `core/hardware.ts` | LED forward voltages, `resistorFor()` |
| `core/prompts/` | Agent instructions and the 3 runtime skills, written once, used by both designers |
| `designers/` | `fake` (replays fixtures/cat.json), `mastra`, `direct`; `DESIGNER` env picks one |
| `api/design.ts` | POST DesignInput, streams DesignEvents as NDJSON |
| `src/` | React app. `src/lib/design-client.ts` reads the stream and resizes photos. |
| `fixtures/cat.json` | Hand-written cat IntentSpec for compiler work |
| `samples/` | Doodle photos (3 heroes + 10 scorecard go here) |
| `scripts/` | Smoke tests and the parts probe. Working Mastra and genai code to copy from. |

## Rules

- `core/`, `designers/` and `api/` import each other with relative paths and a `.js` extension (`'../core/schema.js'`). Vercel runs them as plain Node ESM, so `@/` aliases and extensionless imports break in production. `src/` can use `@/`.
- `api/*.ts` handlers use the web signature: `export async function POST(request: Request): Promise<Response>`.
- tscircuit (`@tscircuit/eval`) runs only in the browser, in a web worker. Never on the server.
- Photos go up as JPEG data URLs of 1280 px or less (`photoToDataUrl`). Vercel rejects request bodies over 4.5 MB.
- Model: `gemini-4-hydrogen` (Mastra id `google/gemini-4-hydrogen`). The key is in `.env.local` as `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_API_KEY`. Never commit it.
- Green LEDs must be ~570 nm parts (Vf about 2.1 V). A 525 nm "true green" needs about 3 V and won't light properly from a coin cell.
- Look: shadcn/ui, Neutral, light mode, Geist Sans and Geist Mono. Greys for all UI; the only colour is the board and LED dots. Short sentence-case words: "Upload photo", "Build it", "Change it", "Download files".

## Status

- Phase 0 done: app scaffolded, `/api/design` streams from the fake designer, deployed.
- Smoke test (5 Dec, synthetic cat doodle): Mastra + base64 image + structuredOutput + a tool works first try, 2 steps, about 7 s. Direct genai is about 4 to 5 s. Boxes landed on the eyes and nose. Start Phase 1 on `DESIGNER=mastra`; the 10:45 time box still applies.
- Not tested yet: Mastra skill loading, a real marker-on-card photo.
