# Napkin

Draw a doodle with notes ("eyes glow", "press nose"); Gemini turns it into an IntentSpec; our code turns that into a light-up badge PCB.
Hackathon build: JustBuildLah, 5 Dec 2026. The full plan, phases and cut order are in `docs/PLAN.md`. Read it before starting a phase.

## Commands

- `pnpm dev`: app plus `/api/*` on one port (dev/api-plugin.ts runs the same handlers Vercel runs)
- `pnpm build`: type check, then production build. Run it before every deploy.
- `pnpm smoke:mastra [image]` / `pnpm smoke:direct [image]`: Gemini on a photo, default `samples/test-cat.png`
- `pnpm e2e [images] [--designer mastra|direct] [--spec-only]`: the whole chain in Node; results in `samples/results/`
- `pnpm scorecard [--designer mastra|direct] [--only N] [--rescore]`: the 10-doodle scorecard; results in `samples/scorecard/results.json`, page at `/scorecard`
- `pnpm probe`: build each part alone with tscircuit and print pins and footprints (results in `docs/parts.md`)
- Deploy: not set up yet. When it is: `vercel --prod`, with the same env vars as `.env.local` set on the Vercel project.

## Layout

| Path | What |
| --- | --- |
| `core/schema.ts` | IntentSpec zod schema, colours, triggers, limits. The contract. Change it only on purpose. |
| `core/designer.ts` | `Designer` interface and `DesignEvent`. The swap point between Mastra and direct. |
| `core/check.ts` | `checkDesign`: rules. The agent's `check_design` tool and the app both call it. Phase 1, Agent A. |
| `core/compile.ts` | IntentSpec to parts and wires to tscircuit code. Pure TS, no AI. Phase 1, Agent B. |
| `core/hardware.ts` | Verified footprints, pin names, JLC LED parts, `resistorFor()`. Details in `docs/parts.md`. |
| `core/prompts/` | Agent instructions and the 3 runtime skills, written once, used by both designers |
| `designers/` | `fake` (replays fixtures/cat.json), `mastra`, `direct`; `DESIGNER` env picks one |
| `api/design.ts` | POST DesignInput, streams DesignEvents as NDJSON |
| `src/` | React app. `src/lib/design-client.ts` reads the stream and resizes photos. |
| `fixtures/cat.json` | Hand-written cat IntentSpec for compiler work |
| `samples/` | Doodle photos (3 heroes + 10 scorecard go here) |
| `scripts/` | Smoke tests and the parts probe. Working Mastra and genai code to copy from. |

## Rules

- zod: import from `'zod/v4'`, never `'zod'`. The installed package is zod 3.25.76 because tscircuit breaks on zod 4; `zod/v4` inside it is the zod 4 API, which Mastra and `z.toJSONSchema` use. Don't upgrade zod.
- tscircuit builds: `executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })`. Use `mainComponentPath`, not `entrypoint` (that one doesn't render the default export). Some tscircuit packages ship raw `.ts`; `tsconfig.app.json` maps them to `src/board/raw-ts-stub.d.ts`. Node-side code (tests/, api/, designers/) loads `@tscircuit/eval` by a variable name so `tsc` doesn't follow it.
- Vite 8 allows one dev server per project. For a second one, add `--bypass-lock` and a different `--port`.
- Only one React is allowed: `pnpm-workspace.yaml` overrides react and react-dom to 19.3.1. Two copies break every tscircuit build.
- `core/`, `designers/` and `api/` import each other with relative paths and a `.js` extension (`'../core/schema.js'`). Vercel runs them as plain Node ESM, so `@/` aliases and extensionless imports break in production. `src/` can use `@/`.
- `api/*.ts` handlers use the web signature: `export async function POST(request: Request): Promise<Response>`.
- tscircuit (`@tscircuit/eval`) runs only in the browser, in a web worker. Never on the server.
- Photos go up as JPEG data URLs of 1280 px or less (`photoToDataUrl`). Vercel rejects request bodies over 4.5 MB.
- Model: `gemini-4-neon` (Mastra id `google/gemini-4-neon`; was hydrogen until 5 Dec 13:00, switched for accuracy; `GEMINI_MODEL` overrides). The key is in `.env.local` as `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_API_KEY`. Never commit it.
- "Green" on the coin cell means yellow-green 575 nm (C2986030). True green needs 2.6 to 3.3 V, so it belongs with blue in the USB-C stretch.
- tscircuit builds fetch KiCad footprints and supplier data over the network (about 3 s for a full badge). Expect warnings on every build; only `*_error` entries matter.
- Look: shadcn/ui, Neutral, light mode, Geist Sans and Geist Mono. Greys for all UI; the only colour is the board and LED dots. Short sentence-case words: "Upload photo", "Build it", "Change it", "Download files".

## Status

- Phase 4 done: Change it by typing and by voice (`api/transcribe.ts`, WAV in the browser, `TRANSCRIBE_MODEL`), Download files (`src/lib/export.ts`: Gerbers, drills, BOM, CPL, source, README; vias 0.3/0.6 mm set on `<board>` for JLCPCB), `/scorecard` with `pnpm scorecard` (10 of 10 on script-drawn test doodles; swap in real photos per `samples/scorecard/README.md`), Use camera with an A5 frame and camera picker (`src/components/app/Webcam.tsx`).
- Phase 3 done: design-review retry, `thinkingLevel: 'low'` (`GEMINI_THINKING`), hero doodles 9/9 correct at about 8.5 s, 429/5xx retry with `GEMINI_API_KEY_BACKUP`, 45 s deadline. Confirm step (click a light to recolour or regroup, `src/lib/edit-spec.ts`), hero samples in `samples/hero/` (swap a photo, then run `samples/hero/make-runs.ts`), last good run in IndexedDB with Replay, saved-run fallback for samples, plain errors. 3D: simple models for holder, switches and button (`core/hardware.ts`, `src/board/dress.ts`), framed camera and Show back (`src/board/Board3D.tsx`).
- Phase 2 done: the page runs Draw → Understand → Board (`src/hooks/use-napkin.ts`, `src/components/app/`), PhotoOverlay boxes and `summarize()`. Cat doodle to board in about 13 s with Mastra. `pnpm e2e [images] [--spec-only]` runs photo → agent → check → build in Node and saves `samples/results/<name>.json`; all 11 sample doodles and 72 stress designs build with 0 errors.
- Phase 1 done: `checkDesign` (all rules, 29 tests), Mastra and direct designers (cat 11 to 14 s on Mastra, 8 s direct), compiler (cat, robot, heart, flower, pumpkin all build with 0 errors), browser worker build (2.8 s first, 1.1 s after) and BoardView with 3D/PCB/Schematic tabs (`/?dev=board`).

- Phase 0: app scaffolded, `/api/design` streams from the fake designer. Not deployed and no remote yet (Vercel team to pick: personal or ravnlabs).
- Smoke test (5 Dec, synthetic cat doodle): Mastra + base64 image + structuredOutput + a tool works first try, 2 steps, about 7 s. Direct genai is about 4 to 5 s. Boxes landed on the eyes and nose. Start Phase 1 on `DESIGNER=mastra`; the 10:45 time box still applies.
- Parts probe done: every part and a full cat badge build with 0 errors in about 3 s. Pins, footprints and LED parts are in `core/hardware.ts` and `docs/parts.md`.
- Not tested yet: Mastra skill loading, a real marker-on-card photo, tscircuit in the browser worker.
