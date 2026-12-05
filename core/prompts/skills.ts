// Runtime skills: loaded only when needed (Mastra createSkill), or appended to the prompt (direct designer).
export const SKILLS = {
  'reading-doodles': {
    description: 'How to read a doodle photo: landmarks, handwriting, arrows and trigger words. Load when a photo is attached.',
    body: `- Find the outline of the drawn thing first: it sets shape.box_2d.
- Read every handwritten word. Words near a feature apply to that feature.
- Arrows and circles are pointers: the word at the tail applies to what the head points at.
- "glow", "light", "shine" = a light. "press", "push", "button", "tap" = press. "flip", "switch", "turn on" = toggle.
- Count things you'd expect a light in ("every petal", "each point"): one landmark each.
- Boxes should hug the feature, not the whole face.`,
  },
  'edit-requests': {
    description: 'How to apply a typed or spoken change to the current design. Load when a change is requested.',
    body: `- Change only what was asked. Keep every landmark id and box you aren't asked to move.
- "make the eyes green" changes those lights' color and nothing else.
- Then call check_design again.`,
  },
  'design-review': {
    description: 'How to fix check_design errors. Load when check_design returns errors.',
    body: `- Fix each error with a supported change: drop extra lights, merge groups, move a control to a free landmark.
- For every fix that changes what the user asked for, add one plain note saying what changed and why.`,
  },
} as const

export type SkillName = keyof typeof SKILLS
