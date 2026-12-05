# Napkin

Software has vibe coding. Hardware has Napkin.

Draw a shape on paper and write what should light up and how, like "eyes glow red, press the nose". Take a photo. Napkin turns it into a real light-up badge you can order: a circuit board cut to your drawing, LEDs where you drew them, a button or switch where you asked, and a coin cell on the back.

[![Napkin launch film: a cat doodle on paper next to the cat-shaped board it became, its eyes lit](docs/napkin-launch-film.jpg)](https://napkin-690615710872.asia-southeast1.run.app/napkin-launch-film.mp4)

[Watch the launch film](https://napkin-690615710872.asia-southeast1.run.app/napkin-launch-film.mp4) (1:16)

Try it: **[napkin-690615710872.asia-southeast1.run.app](https://napkin-690615710872.asia-southeast1.run.app/app)**

Built in one day at JustBuildLah, 5 December 2026.

## How it works

1. **Read.** A Gemini agent (`gemini-4-neon` through [Mastra](https://mastra.ai)) looks at the photo and writes a small plan: the board's shape, where each feature is, which lights go where, in which colour, and what turns them on. It checks the plan against the hardware rules with a `check_design` tool and fixes what fails. It reads drawn parts too: a bulb becomes a light, a switch or button becomes the control, and a drawn battery says where the coin cell goes. Anything it can't build (a wagging tail, a blue LED on a coin cell) is listed with a plain reason, never dropped silently.
2. **Confirm.** The plan shows as blue marks on your drawing and one plain sentence ("2 red lights in the eyes. They light while you press the nose."). Click a light to change its colour or group, with no AI call.
3. **Build.** A compiler written in plain TypeScript (no AI) turns the plan into [tscircuit](https://tscircuit.com) code: LEDs with their own resistors, the switch or button, the coin cell holder. The browser builds and routes it in a web worker. The board is cut to the outline traced from your photo, and your drawing's lines are printed on the front.
4. **Change it, then order it.** Type or say a change ("make the eyes green") and the board rebuilds. **Download files** gives a zip for JLCPCB: Gerbers and drills, BOM and placement files, and the tscircuit source.

The electronics never change; the drawing only changes the art, the counts, the colours and the positions. That is why every board can be checked and routed in seconds.

## What works

- **Doodle to board in about 15 to 30 seconds:** about 10 to 20 s for the agent (14 s on average), 2 to 12 s for the build. You watch it happen: the agent's thinking, its checks and each light landing on your drawing, then the board being written, placed and routed.
- **Scorecard: 10 of 10** test doodles became the board they meant. Each is scored on intent, placement, honesty and a clean build (`/scorecard`, `pnpm scorecard`). These are script-drawn test cards. Real photos can be swapped in (see `samples/scorecard/README.md`).
- **Boards cut to the drawing:** 3 of 3 hero samples and 8 of 10 scorecard doodles. The other two (a flower and a rocket) are too narrow for the coin cell, so they fall back to a rounded shape and say why.
- **Every board routes with 0 errors:** all 11 sample doodles and 72 stress designs.
- **Upload a photo or use a live camera,** with samples to try first.
- **Change by voice,** confirm-step edits, Replay of your last good run, and a saved-run fallback when the AI is slow or down.

## What doesn't (yet)

- **Four colours only:** red, orange, yellow and a yellow-green. A 3 V coin cell can't drive blue, white or pink properly. USB-C power would allow them; it isn't built.
- **Limits:** up to 6 lights in up to 2 groups. Each group is always on, lights while pressed, or switches on and off. No sound, motion or animation patterns.
- **Silkscreen:** the printed outline looks slightly stair-stepped up close.
- **Not ordered yet:** no board has been made from these files, so the Gerbers, parts and assembly files are unproven at a real fab.

## Run it

```sh
pnpm install
cp .env.example .env.local   # add your Gemini API key
pnpm dev
```

The landing page is at `/` and the app at `/app`.

| Command | What it does |
| --- | --- |
| `pnpm test` | unit tests (rules, compiler, tracing, export) |
| `pnpm e2e [images]` | photo → agent → check → build in Node |
| `pnpm scorecard` | scores the 10 test doodles (calls Gemini) |
| `DESIGNER=fake pnpm dev` | runs the app with no API key |
| `pnpm build && pnpm start` | the production server: the built app and the API on `$PORT` (8080) |

`/?dev=look&stage=draw|understand|board` shows the design system on a saved run. See `docs/DESIGN.md`.

### Deploy (Cloud Run)

The `Dockerfile` builds the app and runs `server/index.ts`. The Gemini key lives in Secret Manager (`gemini-api-key`). Build the image here, push it, and point Cloud Run at it:

```sh
IMG=asia-southeast1-docker.pkg.dev/PROJECT/cloud-run-source-deploy/napkin:$(git rev-parse --short HEAD)
docker build -t $IMG . && docker push $IMG
gcloud run deploy napkin --image $IMG --region asia-southeast1 --allow-unauthenticated \
  --memory 2Gi --cpu 2 --timeout 300 --cpu-boost --min-instances 1 \
  --set-env-vars DESIGNER=mastra,GEMINI_MODEL=gemini-4-neon \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest,GOOGLE_GENERATIVE_AI_API_KEY=gemini-api-key:latest
```

## Stack

Vite, React 19, TypeScript and Tailwind. Mastra and Gemini for the agent; tscircuit for the board, its routing and the 3D, PCB and schematic views. The agent runs on the server (`api/design.ts`) and streams its steps to the page.

## License

MIT. See `LICENSE`.
