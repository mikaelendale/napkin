# Napkin — Build Plan

Dec 4, 2026 · @mike

## Verdict on the new direction

Go with light-up badges. It's a better product and a better Gemini showcase than schematic reading, but it needs narrowing further than the brief proposes.

**What gets better**

- **Anyone can use it.** You draw a cat, not a resistor.
- **Gemini reasons instead of recognising.** It turns "eyes glow" into two lights placed on the eyes it found in your drawing, which is spatial reasoning plus intent, the thing these judges reward.
- **The output is an object people want to hold:** their own drawing as a real board.
- **Less risk on the hard part.** The old plan depended on reading wires correctly, the known weak spot for vision models. The new plan has no wires to read: our code generates every connection from a template.

**Where I'd push back**

- **Narrow the colours.** A single 3 V coin cell can't drive blue, white or pink LEDs reliably. The MVP is four warm colours, and pink becomes red with a note on screen. (Details under Hardware vocabulary.)
- **Three interactions, not twelve:** always on, press to light, flip a switch. Blinking and brightness wait.
- **Two light groups and six LEDs at most.** A coin cell is built for tiny loads.
- **Drop schematic mode for tomorrow.** It shares the backend but needs its own prompt, tests and UI state. Only the parts-and-wires contract survives, as an internal format.
- **Fewer runtime skills.** Three conditional skills instead of six, because Mastra loads each skill through an extra model step. Knowledge every request needs goes in the agent's instructions.
- **The theme is now the weakest link.** "Something you'll use every day" fits a badge maker less well than a daily tool. The best answer I have: you'd wear the badge every day, and makers sketch every day. Decide how much that matters to you.

**Note:** the brief cut off partway through section 6. I took its intent to be: skills teach the agent how to think, tools do exact work in code. That's the split used below.

## The pitch

**Software has vibe coding. Hardware has Napkin. Draw what you want; we'll figure out the electronics.**

- **Stage moment:** you hold up a cat doodle with "eyes glow" and "press nose" scribbled on it. The screen shows the agent working ("found 2 eyes, a nose, a request for a button"), then a cat-shaped board rises in 3D with LEDs in the eyes and a button on the nose.
- **The twist:** the judge says "make the eyes green" out loud, and the board rebuilds.
- **Proof:** a scorecard of 10 doodles with the real number shown.
- **Say it on stage:** Napkin makes light-up badges and art, not robots. A drawing of a robot becomes a robot-shaped badge, never a robot. That limit is why it works.

## Build phases

Six phases, each ending in something you can demo, so if the day stops early you still have a working product.

&#91;embedded content: Build day by hour · phases 0 to 5\]

### Phase 0 · Setup (9:00 to 10:00, during the talks)

- [ ] Repo: Vite, React, TypeScript, Tailwind, shadcn/ui, deployed to Vercel with the Gemini key
- [ ] Install `@tscircuit/eval`, `@tscircuit/runframe`, `@mastra/core`, `@google/genai`, zod
- [ ] `core/` folder with the IntentSpec zod schema
- [ ] Probe: build a battery, LED, button and slide switch alone; write down their pin names and footprints
- [ ] At check-in, ask: deadline and format, whether earlier code counts, filming rules

**Done when:** the empty app is live and the pin names are written down.

### Phase 1 · Two halves in parallel (10:00 to 11:00)

**Agent A, the brain**

- [ ] `/api/design`: Mastra agent on `google/gemini-4-hydrogen`, cat photo in, IntentSpec out
- [ ] `core/check.ts`, wired in as the `check_design` tool
- [ ] 10:45: if Mastra isn't working, set `DESIGNER=direct` and move on

**Agent B, the builder**

- [ ] `core/compile.ts`: a hand-written cat IntentSpec becomes a netlist, then tscircuit code
- [ ] Web worker build with `@tscircuit/eval`, board shown in `CircuitJsonPreview`

**Done when:** a photo gives back a valid plan, and a plan gives back a 3D board.

### Phase 2 · Connect (11:00 to 12:00)

- [ ] Upload a photo, then agent, compile, board on screen
- [ ] Landmark boxes drawn on the photo
- [ ] Plain-English summary of the plan

**Gate at 12:00:** one doodle becomes one board. If not, the demo uses only the 3 hero samples.

### Phase 3 · Make it solid (12:45 to 14:00)

- [ ] Rules checker plus the `design-review` retry
- [ ] Confirm step: click a light to change its colour or group
- [ ] Agent trace streaming on screen
- [ ] Overlap nudges, board scale-up, clear error messages
- [ ] 3 hero samples saved, plus a "Replay last good run" button

**Done when:** all 3 hero doodles work every time.

### Phase 4 · Wow features (14:00 to 15:00)

- [ ] "Change it" by typing, then by voice
- [ ] Gerber export as a zip
- [ ] Scorecard: run the 10 doodles, save the results, `/scorecard` page
- [ ] Live webcam capture

**Done when:** you have the real score and the download works.

### Phase 5 · Ship (15:00 to 16:30)

- [ ] Polish: board reveal, real timer, monochrome look; final Vercel deploy
- [ ] Record the hero takes
- [ ] Mostra video, hard stop at 16:10; otherwise a one-take screen recording with voice-over
- [ ] README saying what works and what doesn't, then submit

**Done when:** submitted.

### Stretch (only if ahead)

- [ ] Board cut to the drawing's outline
- [ ] Doodle printed on the silkscreen
- [ ] USB-C power for blue, white and pink

**If you fall behind, cut in this order:** voice, then the live webcam (keep upload), then the confirm-step clicks. Never cut doodle to board, the agent trace, the score or the export.

## Hardware vocabulary

Every board is the same fixed circuit with different counts, colours and positions; the drawing changes the art, never the electronics.

| Item | MVP | Stretch | Out |
| --- | --- | --- | --- |
| Power | One CR2032 coin cell on the back, plus a master on/off slide switch on every board | USB-C power, which unlocks blue, white and pink | Rechargeable cells, anything over 5 V |
| Lights | 1 to 6 single-colour LEDs, each with its own resistor | Up to 10 LEDs on USB-C | RGB or addressable LEDs |
| Colours | Red, orange, yellow, green | Blue, white, pink on USB-C | Anything else |
| Interactions | Always on; press to light (push button); flip to light (slide switch) | Blinking, brightness | Sensors, timers, firmware |
| Groups | Up to 2 groups, each with its own interaction | 3 groups | — |
| Shape | Circle or rounded rectangle fitted to the drawing | Board traced from the doodle's outline, doodle printed on the silkscreen | 3D or flex boards |
| Text | — | Name or initials on the silkscreen | — |

**Why only warm colours on a coin cell.** A typical blue LED needs about 3.4 V ([SparkFun](https://sparkfun.com/products/11372)) and red about 2 V ([forum](https://forum.allaboutcircuits.com/threads/basic-design-of-circuit-with-a-serie-of-led.200667/post-1907816)), while a CR2032 gives 3 V and sags under load. People do run blue LEDs straight off a coin cell with no resistor ([Hackaday](https://hackaday.io/project/159302/log/148605)), but brightness then depends on the cell, not the design. Red, orange, yellow and green leave headroom for a proper resistor.

**Why one resistor per LED.** LEDs of different colours have different forward voltages, so on a shared resistor the lowest one takes the current and outshines the rest ([forum](https://forum.allaboutcircuits.com/threads/basic-design-of-circuit-with-a-serie-of-led.200667/post-1907816)). SparkFun's skull badge warns against mixing colours for exactly this reason ([SparkFun](https://sparkfun.com/products/14636)). With a resistor each, cat eyes can be red and green on one board.

**Why six LEDs and low current.** Energizer rates the CR2032's 235 mAh at a load of only 190 µA ([Hackaday, quoting Energizer](https://hackaday.io/project/169882/log/177590-power-source)). The compiler targets about 2 mA per LED, so six lit at once draw about 12 mA. That's fine for a badge you press now and then, but it's not all-day light. Each resistor is (3.0 V − LED forward voltage) ÷ target current, rounded up to a standard value, using the forward voltage from the chosen LED's datasheet.

**The circuit is always this:** battery → master switch → the power rail. For each group, the rail goes either straight to the group (always on) or through its button or switch. Each LED's resistor hangs off its group's line.

**Placement on the board:** LEDs and buttons go on the front, where the drawing put them. The battery holder, master switch and resistors go on the back, so the front stays clean art. tscircuit places parts on either side with its `layer` prop ([skill](https://raw.githubusercontent.com/tscircuit/skill/main/SKILL.md)).

**Footprint gap:** tscircuit's `<battery>` docs give its pins (`pos`, `neg`) but no coin-cell holder footprint ([docs](https://docs.tscircuit.com/elements/battery)). Tonight, find a CR2032 holder footprint with `tsci search "CR2032" --jlcpcb`. If there isn't a good one, the fallback is a labelled 2-pin battery pad.

## How it works

Gemini does the creative half, turning a doodle into a design; our code does the exact half, turning that design into a board.

&#91;embedded content: Napkin v2 pipeline · agent loop, then deterministic build\]

The agent checks its own draft with `check_design` before answering. A change in words or voice goes back to the same agent with the current spec. From Compile on, the original v1 pipeline runs unchanged.

## IntentSpec and the template compiler

The IntentSpec is the only thing the agent produces and the only thing the rest of the app reads, so the agent can be swapped without touching anything else.

**IntentSpec** (a zod schema in `core/`, sent to Gemini as JSON Schema):

```json
{
  "theme": "cat badge",
  "shape": { "kind": "circle", "box_2d": [80, 120, 900, 880] },
  "landmarks": [
    { "id": "left_eye", "label": "left eye", "box_2d": [300, 280, 400, 400] },
    { "id": "right_eye", "label": "right eye", "box_2d": [300, 600, 400, 720] },
    { "id": "nose", "label": "nose", "box_2d": [470, 470, 540, 540] }
  ],
  "groups": [
    { "id": "eyes", "trigger": "press", "control_at": "nose" }
  ],
  "lights": [
    { "at": "left_eye", "color": "red", "group": "eyes" },
    { "at": "right_eye", "color": "red", "group": "eyes" }
  ],
  "notes": ["Pink needs more voltage than a coin cell gives, so the eyes are red. Pick USB-C power for pink."],
  "unsupported": []
}
```

Boxes use Gemini's native `[ymin, xmin, ymax, xmax]` scaled 0 to 1000 ([docs](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/bounding-box-detection)). `trigger` is one of `always`, `press` or `toggle`. `color` is one of the four supported colours. Anything else the drawing asks for goes in `unsupported` with a plain reason, never silently dropped.

**Compiler** (`core/compile.ts`, pure TypeScript, no AI):

1. **Board:** map the 0 to 1000 space onto a board of about 50 mm, keeping the aspect ratio, with a 40 mm minimum so the coin cell fits on the back. MVP shape is a circle or rounded rectangle; the traced outline is a stretch, using the board's `outline` prop, an array of points ([docs](https://docs.tscircuit.com/elements/board)).
2. **Parts:** `BAT1` and `SW_PWR` on the back. For each group, a button or slide switch at its `control_at` landmark, or nothing for `always`. For each light, an LED at its landmark's centre on the front, with its resistor directly behind it on the back.
3. **Wires:** written by the template in the original `parts` and `wires` contract, so the old check step and tscircuit converter are reused as they are.
4. **Collisions:** if two parts land on top of each other, nudge them apart along the line between them. If the build still reports placement errors, scale the board up 15% and rebuild.

**Validation** (`core/check.ts`): the schema, plus rules: at most 6 lights and 2 groups, every light's group exists, every `at` names a landmark inside the shape, controls don't sit on lights, total current under the budget. The agent calls this same function as a tool.

## The design agent

Use one Mastra agent, time-boxed to 45 minutes behind a switch, with a plain Gemini call ready as the fallback. Mastra's docs back most of what we need, but one thing only a live test can settle: whether Gemini 4 takes our photo through Mastra.

**What the Mastra docs confirm**

| Need | What the docs say | Fit |
| --- | --- | --- |
| Skills on one agent | Skills can attach to one agent in code with `createSkill`, no workspace needed, and inline skills stay in memory ([docs](https://mastra.ai/docs/skills)) | Good for serverless: no files on disk |
| How skills load | The agent gets `skill`, `skill_read` and `skill_search` tools to load skills mid-conversation ([docs](https://mastra.ai/docs/skills)) | Each load is an extra model step, so keep skills few |
| Gemini | `google/gemini-4-hydrogen` is in Mastra's model list; the key goes in `GOOGLE_GENERATIVE_AI_API_KEY` ([docs](https://mastra.ai/models/providers/google)) | Good |
| Image input | Messages take image parts as a URL, a data URL or base64 ([reference](https://mastra.ai/reference/agents/generate)) | Untested with Gemini 4. A forum thread reports base64 images to Gemini failing in a Mastra beta, marked solved ([thread](https://www.answeroverflow.com/m/1439883026518507532)). Test this first. |
| Structured output | Pass a schema in `structuredOutput`; read `response.object` ([docs](https://mastra.ai/docs/agents/structured-output)) | Good |
| Tools plus structured output | Some models can't do both at once; `jsonPromptInjection: 'auto'` picks a working mode ([docs](https://mastra.ai/docs/agents/structured-output)) | Set it from the start |
| Tools | `createTool` with `id`, `description`, `inputSchema`, `outputSchema` and `execute` ([docs](https://mastra.ai/docs/agents/using-tools)) | Good |
| Streaming | `fullStream` emits `tool-call`, `tool-result`, `step-start` and `step-finish` ([docs](https://mastra.ai/docs/guides/streaming.md)) | Drives the live trace in the UI |
| Step limit | `maxSteps` defaults to 5 ([reference](https://mastra.ai/reference/agents/generate)) | Set it to 6 |
| Vercel | The docs show `agent.generate` called inside a Vercel function ([guide](https://mastra.ai/guides/deployment/vercel/llms.txt)) | Use Mastra as a library inside our function; no Mastra server or deployer |
| Thinking level | Google options go through `providerOptions.google`, but the docs don't name the thinking field ([reference](https://mastra.ai/reference/agents/generate)) | Leave Hydrogen's default |

**Skills versus tools.** Skills are written guidance the agent reads when it needs it. Tools are our code, which the agent calls and can't argue with.

|  | Name | Loaded or called when | What it holds or does |
| --- | --- | --- | --- |
| Instructions (always on) | — | Every request | The hardware vocabulary, the limits, the IntentSpec rules, "never build the depicted object" |
| Skill | `reading-doodles` | A photo is attached | How to find landmarks, read handwriting, treat arrows and circles as pointers, map words like "glow" or "press" to triggers |
| Skill | `edit-requests` | A typed or spoken change | Change only what was asked, keep landmark ids, re-check |
| Skill | `design-review` | `check_design` returned errors | How to turn each error into a supported fix and explain it in one line |
| Tool | `check_design` | Before the final answer, and after any fix | Runs `core/check.ts`: schema, limits, current budget. Returns errors and warnings. |

This folds the brief's six skills into three. LED, button and power knowledge is needed on every request, so it lives in the instructions rather than costing a skill load. Spatial layout is part of reading a doodle. These are the product's runtime skills; the Claude Code skills (tscircuit, `gemini-api-dev`) are only for building the app.

**One loop:** photo + note → load `reading-doodles` → draft spec → `check_design` → (if errors: load `design-review`, fix, check again) → final IntentSpec as structured output. That's 3 to 6 steps.

**The swap point.** Everything outside `designers/` sees one interface:

```ts
type DesignInput = { image?: string; text?: string; current?: IntentSpec }
type DesignEvent =
  | { type: "step"; label: string }   // "Loaded reading-doodles", "check_design: 1 error"
  | { type: "done"; spec: IntentSpec }
interface Designer { run(input: DesignInput): AsyncIterable<DesignEvent> }
```

`designers/mastra.ts` and `designers/direct.ts` both implement it, and the `DESIGNER` env var picks one. The direct version is one `@google/genai` structured-output call using the same instructions and skill text, then `check_design` in code, with one retry carrying the errors. It emits the same events, so the UI never knows which ran. The instruction and skill texts live once, in `core/prompts/`.

**Time box:** Agent A, 10:00 to 10:45. Switch to `direct` on the first of these, without debugging: the image is rejected or ignored, structured output fails twice, a run takes over 30 s, or the skill tools never appear.

## Tech stack

The original stack stays; the new pieces are Mastra on the server and a shared `core/` package of schemas, rules and the compiler.

| Layer | Choice | Change from v1 |
| --- | --- | --- |
| App | Vite, React, TypeScript, Tailwind, shadcn/ui | Same |
| Shared logic | `core/`: zod schemas, `check.ts`, `compile.ts`, prompt texts | New. Imported by both the server function and the browser. |
| Design agent | Mastra `Agent` with `google/gemini-4-hydrogen`, 3 inline skills, 1 tool | New, behind the `DESIGNER` switch |
| Fallback | `@google/genai` structured output | Was the main path, now the fallback |
| Server | Vercel functions: `/api/design` streams `DesignEvent`s as NDJSON | Replaces `/api/read` and `/api/edit` |
| Circuit engine | `@tscircuit/eval` in a web worker ([docs](https://docs.tscircuit.com/guides/programmatically-building-circuits)) | Same; tscircuit never runs on the server |
| Viewer | `CircuitJsonPreview` from `@tscircuit/runframe`, iframe fallback ([README](https://github.com/tscircuit/runframe)) | Same |
| Export | `circuit-json-to-gerber` plus JSZip ([npm](https://npmjs.com/package/circuit-json-to-gerber)) | Same |
| Camera and voice | `getUserMedia`, canvas, `MediaRecorder` | Same |
| Shape tracing (stretch) | Our own contour trace and simplify, about 60 lines, no library | New |
| Claude Code skills (dev only) | tscircuit skill, Google's `gemini-api-dev` skill ([tscircuit](https://raw.githubusercontent.com/tscircuit/skill/main/SKILL.md), [Gemini](https://github.com/google-gemini/gemini-skills/blob/main/skills/gemini-api-dev/SKILL.md)) | Same |

**Not used:** a database, agent memory, RAG, auth, Mastra workflows, a Mastra server or deployer, multiple agents.

## UI

One page in three states, with the drawing always on screen next to the board.

1. **Draw**
   - Webcam with a dashed frame, or Upload photo, or Try a sample (3 pre-shot hero doodles).
   - Hint card: "Draw a shape. Write what should light up and how. Use thick marker."
   - Example chips under it: "eyes glow red", "press the nose", "flip to light the heart".
2. **Understand**
   - Landmark boxes land on the photo one by one, labelled "left eye", "nose".
   - **Agent trace** on the right, fed by `DesignEvent`s: "Reading the doodle", "Found 3 landmarks", "check\_design: ok". This is where judges watch Gemini think.
   - A plain-English summary: "2 red lights in the eyes. They light while you press the nose. Coin cell on the back." Notes like the pink-to-red swap show here.
   - "Build it" continues. Clicking a light changes its colour or group without another AI call.
3. **Board**
   - Drawing on the left, board on the right, 3D first, then PCB and schematic tabs.
   - Chips: LEDs, groups, current in mA, board size in mm, errors.
   - A real timer: "doodle to board in N s".
   - Export Gerbers, and a "Change it" box with a mic button that goes back through the same agent.
4. **Scorecard** (`/scorecard`): a grid of the 10 test doodles, each with its pass or fail marks.

## Look and feel

Monochrome and plain: shadcn/ui in black, white and greys, so the only colour on screen is the board and its lights.

&#91;embedded content: Screen layout · one page, monochrome\]

- **Base:** shadcn/ui with the Neutral base colour, picked during `shadcn init`. Default radius and components; no custom theme work.
- **Colour rule:** greys for every piece of UI. Two exceptions, because they are the product: the small LED colour dots and the board render itself.
- **Type:** Geist Sans for text, Geist Mono for part names, values and the timer. Regular and medium weights only.
- **Mode:** light by default, since it reads better on a projector. Dark mode through shadcn's class toggle only if there's time.
- **Layout:** one screen. A header with the name and Upload photo; a card for the drawing on the left and a card for the board on the right, with 3D, PCB and Schematic tabs; agent steps and the change box underneath.
- **Components:** Button, Card, Tabs, Badge, Input, ScrollArea for the agent steps, Tooltip, Sonner for toasts, Skeleton while loading. Icons from lucide-react, which shadcn already uses.
- **Photo overlay:** thin dashed boxes in the text colour with small grey labels. No highlight colour.
- **Motion:** fades and the board reveal only. No gradients, no extra shadows, no illustrations.
- **Words:** short, sentence case: "Upload photo", "Build it", "Change it", "Download files".

## Scorecard

Ten doodles, drawn tonight with the intended design written on the back, give you the number you say on stage.

| # | Doodle and note | What it tests |
| --- | --- | --- |
| 1 | Cat face, "eyes glow pink, press nose" | Landmarks, press trigger, the pink-to-red swap |
| 2 | Robot face, "eyes always on, antenna lights when pressed" | Two groups |
| 3 | Heart with initials, "flip to light" | Toggle trigger |
| 4 | Flower, "every petal glows yellow" | Count (5 lights), always on |
| 5 | Rocket, "orange flame when I press the button" | Fire colour, control placed by an arrow |
| 6 | Ghost, "green eyes" | Defaults: no trigger written means always on |
| 7 | Star, "one light in each point" | Spatial counting |
| 8 | Smiley, arrow to a cheek saying "button here" | Arrows as pointers |
| 9 | Dog, "tail wags, eyes red" | The wag goes to `unsupported`, the eyes still work |
| 10 | Pumpkin, "8 lights, blink" | Over the limit and unsupported: capped at 6 with a note, blink refused |

**Four checks per doodle:**

- **Intent:** light count, colours and triggers match the back of the card, after the documented swaps.
- **Placement:** each LED sits inside the feature it was meant for, judged by eye on the overlay.
- **Honesty:** unsupported asks are named, not silently dropped.
- **Board:** routed with zero errors.

The headline is "N of 10 doodles became the board I meant", where a doodle counts only if it passes all four. Run it once around 2 pm and save the results.

## Tonight, before you sleep

About an hour of tests and drawing, no project code. In priority order, so stop wherever sleep wins.

- [ ] **Go/no-go, 15 min.** Draw the cat doodle, paste the photo into AI Studio, and ask `gemini-4-hydrogen` for landmarks with boxes plus the lights and triggers as JSON. If the eyes and nose land in the right places, Napkin v2 is on.
- [ ] **Mastra smoke test, 15 min, throwaway folder.** One script: a Mastra `Agent` on `google/gemini-4-hydrogen` gets the cat photo as a base64 image part with a tiny `structuredOutput` schema. If it fails, start tomorrow on `direct` and skip Mastra.
- [ ] **Footprints, 10 min.** In the same folder, `tsci search "CR2032" --jlcpcb`, plus a small slide switch and a tactile button. Write down the footprint strings.
- [ ] **Draw the 13 doodles:** the 10 scorecard ones plus 3 hero ones (cat, robot, heart). Thick black marker on A5 white card, intended design on the back.
- [ ] **Photograph all 13** in good light for the samples and the upload fallback.
- [ ] **Limits** at [aistudio.google.com/rate-limit](https://aistudio.google.com/rate-limit); set up a billing-enabled backup key if they look tight. The agent uses 3 to 6 calls per design, more than v1's 1 to 3.
- [ ] **Install the two Claude Code skills,** log in to Vercel, ready the screen recorder.
- [ ] **Pack** markers, cards, a webcam or phone stand, chargers. **Sleep by 1:30 am.**

## Risks and fallbacks

Each fallback is already built into the plan, so no risk turns into a rewrite on the day.

| Risk | How you'll notice | Fallback |
| --- | --- | --- |
| Mastra won't take the photo, or runs slow | Smoke test tonight, or the 10:45 time box | `DESIGNER=direct`. Same prompts, same events, nothing else changes. |
| Skill loads make runs slow | Over 30 s in the trace | Move the skill text into the instructions and drop the skill tools |
| Landmark boxes miss the features | Scorecard placement under 7 of 10 | Clicking a landmark in the Understand step drags its light there |
| Agent invents parts or colours | Can't get past the schema | The zod enums reject them, and `check_design` explains why |
| No coin-cell holder footprint | Tonight's search | Labelled 2-pin battery pad, said plainly on stage |
| Parts overlap on small shapes | Placement errors | Nudge, then scale the board up 15%, all in our code |
| Doodle tracing looks bad | Stretch only | Circle or rounded rectangle, which is the MVP anyway |
| Rate limits, with 3 to 6 calls per design | 429 errors | Backup key; samples and scorecard cached |
| Judges mark down the theme | Q&A | "You wear it every day", and show the gift use case |
| A judge asks for blue | Live | "That needs USB-C power, it's the next thing we add", and show the note the agent wrote |
| Live demo flakes | Anything | Replay last good run, plus the recorded video |
| Mostra eats build time | No usable cut by 16:00 | One-take screen recording with your voice over it |

## Demo script and video

The video and the live demo tell one story, and a doodle becomes a board within 30 seconds of the start.

**Video beats (60 to 90 s):**

1. **0 to 6 s:** "Software has vibe coding. Hardware still needs an engineer."
2. **6 to 15 s:** a hand draws a cat and scribbles "eyes glow, press nose", then holds it to the webcam.
3. **15 to 30 s:** boxes land on the eyes and nose while the agent trace ticks along. The note "pink needs more power, using red" shows it knows real electronics.
4. **30 to 42 s:** a cat-shaped board rises in 3D, LEDs in the eyes, button on the nose, with the real timer on screen.
5. **42 to 54 s:** "make the eyes green" spoken, and the board rebuilds.
6. **54 to 64 s:** flip the board over: battery and resistors on the back. Export Gerbers.
7. **64 to 76 s:** the scorecard grid, "N of 10 doodles became the board I meant".
8. **76 to 90 s:** "Napkin. Draw what you want. We'll figure out the electronics."

**Live (about 3 min):** the cat hero first, then hand a judge a marker and a blank card to draw their own; if they do, it runs live. If time is short, use the robot or heart hero instead. Close by saying what Napkin won't do: motors, sensors, blue on a coin cell.

**Clips for Mostra while building:** the first board from a doodle (about 12:00), the agent trace (about 13:30), a spoken edit, the scorecard grid.

## Sources

- Mastra: [agent skills](https://mastra.ai/docs/skills), [structured output](https://mastra.ai/docs/agents/structured-output), [tools](https://mastra.ai/docs/agents/using-tools), [generate reference](https://mastra.ai/reference/agents/generate), [streaming](https://mastra.ai/docs/guides/streaming.md), [Google models](https://mastra.ai/models/providers/google), [Vercel guide](https://mastra.ai/guides/deployment/vercel/llms.txt), [base64 image thread](https://www.answeroverflow.com/m/1439883026518507532)
- tscircuit: [board outline](https://docs.tscircuit.com/elements/board), [battery](https://docs.tscircuit.com/elements/battery), [led](https://docs.tscircuit.com/elements/led), [built-in elements](https://docs.tscircuit.com/category/built-in-elements), [eval](https://docs.tscircuit.com/guides/programmatically-building-circuits), [runframe](https://github.com/tscircuit/runframe), [agent skill](https://raw.githubusercontent.com/tscircuit/skill/main/SKILL.md), [circuit-json-to-gerber](https://npmjs.com/package/circuit-json-to-gerber)
- Gemini: [bounding boxes](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/bounding-box-detection), [structured outputs](https://ai.google.dev/gemini-api/docs/generate-content/structured-output), [Hydrogen free tier](https://www.toolcolumn.com/learn/gemini-4-hydrogen-vs-carbon-vs-argon), [gemini-api-dev skill](https://github.com/google-gemini/gemini-skills/blob/main/skills/gemini-api-dev/SKILL.md)
- Coin cells and LEDs: [SparkFun blue LED](https://sparkfun.com/products/11372), [SparkFun skull badge](https://sparkfun.com/products/14636), [LED voltages and shared resistors](https://forum.allaboutcircuits.com/threads/basic-design-of-circuit-with-a-serie-of-led.200667/post-1907816), [blue LEDs on a coin cell](https://hackaday.io/project/159302/log/148605), [CR2032 load rating](https://hackaday.io/project/169882/log/177590-power-source)
