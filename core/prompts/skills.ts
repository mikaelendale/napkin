// Runtime skills: loaded only when needed (Mastra createSkill), or appended to the prompt (direct designer).
// Names must be lowercase letters, numbers and hyphens (Mastra validates them).
export const SKILLS = {
  'reading-doodles': {
    description:
      'How to read a doodle photo: the outline, handwriting, arrows and trigger words. Load it when a photo is attached.',
    body: `# Reading a doodle
- Find the outline of the drawn thing first. It sets shape.box_2d and whether a circle or a rounded rectangle fits better.
- Read every handwritten word, even messy ones. A word written on or next to a feature applies to that feature.
- Writing inside the drawing that isn't an instruction (initials like "M + L", a name, a date) is decoration: never a light or a control spot.
- A note that names no feature ("flip to light" under a heart) means the whole shape lights: a symmetric pair of lights inside the outline (the two lobes of a heart), and the control on a free spot inside the shape away from the lights (the bottom tip of a heart).
- Arrows, circles and lines are pointers: the words at the tail apply to whatever the head points at.
- Light words: "glow", "light", "light up", "shine", "lit", "bright" → a light on that feature.
- Press words: "press", "push", "tap", "button", "when I press", "boop" → trigger press.
- Toggle words: "flip", "switch", "turn on", "on/off", "toggle" → trigger toggle.
- No trigger word → always.
- Counting words ("every petal", "each point", "all the windows"): count the drawn features and make one landmark and one light each (petal_1 ... petal_5).
- A mark like "button here" or an X with an arrow is a place for a control: make a landmark for it ("button_spot") where it points.
- Boxes hug the single feature (one eye, not the face). Left and right are as seen in the photo.
- If two features are very close (eyes on a tiny face), keep their boxes separate and tight.`,
  },
  'edit-requests': {
    description:
      'How to apply a typed or spoken change to the current design. Load it when you are given a current design and a change request.',
    body: `# Changing a design
- You get the current IntentSpec as JSON and a change request, often casual or spoken ("make the eyes green", "nose should flip on", "add a light to the tail").
- Change only what was asked. Keep every other field, every landmark id and every box exactly as they were.
- A change that needs a new place (a light on the tail): add a landmark. With a photo, box the feature you see. Without one, place a sensible box inside the shape and say so in a note.
- Colour, light-count and behaviour limits still apply: swap, cap or refuse with a note or an unsupported entry, exactly as for a new design.
- Remove notes that no longer apply (a pink-to-red note after the eyes became green) and keep the rest.
- If a light becomes green, add the note "Green on a coin cell is a yellow-green LED. Pick USB-C power for true green." once; if no light is green any more, remove it.
- Then call check_design.`,
  },
  'design-review': {
    description: 'How to fix the errors check_design returned. Load it when check_design reports errors.',
    body: `# Fixing check_design errors
Fix every error with a supported change, then call check_design again.
- Too many lights: drop the least important ones (keep pairs like eyes together). Note it.
- Too many groups: merge groups that share a trigger. Otherwise fold the extra group into the closest one. Note it.
- A light or control points at a landmark that doesn't exist: fix the id, or add the missing landmark.
- A control sits on a light: move the control to a free landmark, adding one near the feature if needed ("chin", "below_nose"). Note it.
- A landmark sits outside the shape: grow shape.box_2d to include it, or move the landmark box onto the drawing.
- A press or toggle group without control_at: add one. An always group with control_at: remove it.
- Over the current budget: drop lights, as for too many lights. Note it.
- Schema errors: use only the allowed values (colours red, orange, yellow, green; triggers always, press, toggle; shapes circle, rounded_rect) and snake_case ids.
Each fix that changes what the user asked for gets one plain note saying what changed and why.`,
  },
} as const

export type SkillName = keyof typeof SKILLS

/** All skill bodies as one block, for the direct designer (no skill tools there). */
export const ALL_SKILL_BODIES = Object.values(SKILLS)
  .map((s) => s.body)
  .join('\n\n')
