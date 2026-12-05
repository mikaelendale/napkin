# Napkin design system

Napkin should feel like a creative tool from a design-led hardware company, not an AI startup. The page tells one story from left to right: **paper → screen → board** (analog → digital → physical). Every screen uses the same three materials, and each step of the app lives in its own material.

References: Teenage Engineering devices (light aluminium bodies, small black displays, coloured knobs, tiny engraved labels), CMF by Nothing (black, dot-matrix type), industrial-design sketch pages (paper, pen lines, numbered frames). One system is built from them. None is copied.

## Materials

| Material | Where | Look |
|---|---|---|
| **Paper** | the page and the drawing sheet | warm off-white with fine grain, ink text, pen lines |
| **Screen** | everything the agent says | near-black glass inside an aluminium bezel, white mono text, dot-matrix numbers, the blue accent |
| **Studio** | the 3D board | light grey seamless backdrop (product-photo sweep), soft floor shadow |

Aluminium (light grey, brushed) is the device body that holds the screen and the keys.

## Palette (only these)

| Token | Hex | Use |
|---|---|---|
| `paper` | #F5F3EC | page canvas, drawing sheet |
| `ink` | #171717 | text, screen glass |
| `blue` | #078AFF | **the one accent**: the agent's marks on the drawing, the main action, focus |
| `green` | #1E5542 | the circuit board only (and things that are about the board itself) |
| `alu` ramp | #EDEDEA · #DCDCD8 · #CBCBC7 · #A9A9A4 | device bodies, studio, keys |
| LED colours | red / orange / yellow / green from `src/lib/leds.ts` | the lights, nothing else |

No other hues. No purple. No gradients that change hue. Surfaces get texture (grain, brushed metal, a light falloff) so nothing is a flat fill.

## Brand

The logo is the user's: `public/brand/` (icon, logo, lockup, wordmark, white versions). The icon is a blue tile with a soft paper napkin, a face and three sparks; the wordmark is navy #1B2E68 with a cyan dot. In the app the icon is `<Mascot>` (`src/components/brand/Mascot.tsx`), the same SVG with its eyes and sparks tagged so it can work: `reading` (eyes look across, sparks pulse in turn) and `done` (sparks pop once, one blink). The landing page (`/`) is built from the app's own parts: the drawing sheet, the device screen replaying a real saved run, the studio board and the limits on the device. It does not use the pitch deck's slides or backgrounds.

## Type

- **Outfit** (the deck's face) for all text and UI. Weights 400 to 600.
- **Doto** (dot-matrix, variable) for the screen's numbers and big readouts: timer, LED count, current, board size. This is the digital voice. Big and few.
- **Geist Mono** for small screen lines (agent steps) and labels engraved on aluminium.
- Handwriting is never a font. The analog voice is the user's own drawing.

Scale: 12 / 14 / 16 / 20 / 28 / 44 / 72 / 120. Headings track −0.02em. Engraved labels are 10–11 px mono caps, tracked +0.08em. Numbers use tabular figures.

## Shape

- Paper sheet: 3 px corners, a soft two-layer contact shadow (it lies on the desk).
- Aluminium bodies: 22 px corners; screens inside are concentric (22 − bezel).
- Keys: rounded rectangles with a 1 px darker bottom edge; round keys for single actions. Pressed = 1 px down and slightly darker. No hover lift, no glow.
- Rules are 1 px ink at 10%.

## Signature ideas

1. **The line travels.** The user's own strokes are the thread. On paper they are the photo, the agent redraws them as blue pen marks, and on the board they are the white silkscreen. Same lines, three materials.
2. **The screen talks.** Agent steps print line by line on the black screen with a live dot-matrix timer. Nothing looks like a progress bar.
3. **Lights are keys.** Each light is a round key with its LED colour inside; pressing it opens the colour choice.
4. **The mascot** works when Napkin works: in the header and on the screen, its eyes look across the drawing and its sparks pulse while the agent reads or the board builds, always beside words saying what is happening.

## Liveness

The agent and the builder show their work as it happens, like a console on the device screen:

- **Thinking**: Gemini's thought summaries stream in dim text with a caret and a live timer, then fold to "Thought for 4.2 s".
- **Work log**: each skill load and `check_design` call is a row (running, passed, failed with plain reasons, then the retry).
- **The answer forming**: each light appears in the plan and as a blue box on the drawing the moment the model writes it.
- **The build**: "Writing the circuit" shows the real tscircuit code scrolling; the studio draws the board outline, drops the parts in and routes the traces as a hairline figure, then hands over to the 3D board.
- Every moving thing says what it is doing. Nothing looks like a progress bar.

## Rules

- Plain words in the UI. "Paper", "screen" and "studio" are code names, not labels.
- One primary action per step, in blue.
- No side stripes, no coloured shadows, no glass blur, no emoji, no sparkles, no hover lift.
- The tool fits one laptop screen without scrolling; phones stack the materials top to bottom.
- Motion: enters 300–500 ms eased out, fades about 130 ms, exits faster than enters. Anything that moves by itself says what it is doing.
