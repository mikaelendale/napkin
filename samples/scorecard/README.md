# Scorecard doodles

The 10 doodles from the plan's Scorecard table. Each has a photo and a `.expected.json`: the back of the card as data (which features get lights, colours after documented swaps, triggers, where a button must go, what must be refused).

`pnpm scorecard` runs every doodle through the real agent and board builder, scores four checks, writes `results.json` and prints "N of 10". The `/scorecard` page shows the results.

| Check | Passes when |
| --- | --- |
| Intent | Light count, colours and triggers match the card's back, and any button the card places is there |
| Placement | Every light sits inside the feature it was meant for, with that feature's colour and trigger |
| Honesty | Every unsupported ask is named in `unsupported`, and swaps or caps have their note |
| Board | check_design passes and the board routes with 0 errors |

A doodle counts only if all four pass.

## Swapping in real photos

The PNGs are test drawings from `make-scorecard.py`. Their true feature boxes come from the drawing code, so Placement is checked automatically.

To use a real photo of a card, save it next to the drawing with the same stem, for example `01-cat.jpg` (`.jpg`, `.jpeg` or `.webp`). It wins over the PNG. Then:

1. `pnpm scorecard --only 1` runs just that doodle (one Gemini call).
2. Open `/scorecard`, hover the card, and check that every light sits on its feature.
3. Set `"placementByEye": true` (or `false`) in `01-cat.expected.json`.
4. `pnpm scorecard --rescore` updates the score with no Gemini calls and no rebuild.

Until step 3, a real photo's Placement shows "not judged yet" and the doodle doesn't count. Intent still checks automatically, matching lights to features by their labels.

Other flags: `--designer direct`, `--spec-only` (reuse saved designs, rebuild boards).
