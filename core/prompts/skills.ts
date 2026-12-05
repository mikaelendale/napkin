// Runtime skills: loaded only when needed (Mastra createSkill), or appended to the prompt (direct designer).
// Names must be lowercase letters, numbers and hyphens (Mastra validates them).
export const SKILLS = {
  'edit-requests': {
    description:
      'How to apply a typed or spoken change to the current design. Load it when you are given a current design and a change request.',
    body: `# Changing a design
- You get the current IntentSpec as JSON and a change request, often casual or spoken ("make the eyes green", "nose should flip on", "add a light to the tail").
- Change only what was asked. Keep every other field, every landmark id and every box exactly as they were.
- Keep design exactly as it was unless the change is about the board's shape or its printed drawing ("make it round", "bigger ears", "add whiskers"): then change just those parts.
- A change that needs a new place (a light on the tail): add a landmark. With a photo, box the feature you see. Without one, place a sensible box inside the shape and say so in a note.
- Colour, light-count and behaviour limits still apply: swap, cap or refuse with a note or an unsupported entry, exactly as for a new design.
- Remove notes that no longer apply (a pink-to-red note after the eyes became green) and keep the rest.
- If a light becomes green, add the note "Green on a coin cell is a yellow-green LED: true green needs more voltage than a coin cell gives." once; if no light is green any more, remove it.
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
- power_at is wrong (missing landmark, outside the shape, or also a light or control): point it at its own landmark on the drawn battery, or remove it.
- A design part is lost or makes a separate piece: overlap it well into the main body and make it wider. Too narrow: widen that part. No room for the coin cell: give the product a bigger, rounder main body. A design part that can't be drawn: give it the box or points its kind needs.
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
