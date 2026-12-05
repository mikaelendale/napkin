// The finished part of a plan the model is still writing, shaped like a spec for the photo overlay: the app's Read
// step and the landing page's replay draw it the same way.
import type { DraftSpec } from '../../core/designer.js'
import type { IntentSpec } from '../../core/schema.js'

/**
 * The finished part of a draft plan, shaped like a spec for the photo overlay, so each box appears on the drawing
 * as the model writes it. Only landmarks with a full box, and lights and groups whose fields are all there.
 */
export function overlayFromDraft(draft?: DraftSpec): IntentSpec | undefined {
  if (!draft) return undefined
  const full = (b?: number[]) => Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number')
  const landmarks = (draft.landmarks ?? []).filter((l) => l.id && l.label && full(l.box_2d)) as IntentSpec['landmarks']
  // The designed board streams before the landmarks: show it as soon as it has a part to draw.
  if (landmarks.length === 0 && !draft.design) return undefined
  const ids = new Set(landmarks.map((l) => l.id))
  return {
    theme: draft.theme ?? '',
    shape: full(draft.shape?.box_2d) && draft.shape?.kind ? (draft.shape as IntentSpec['shape']) : { kind: 'rounded_rect', box_2d: [0, 0, 0, 0] },
    landmarks,
    groups: (draft.groups ?? []).filter((g) => g.id && g.trigger) as IntentSpec['groups'],
    lights: (draft.lights ?? []).filter((l) => l.at && l.color && l.group && ids.has(l.at)) as IntentSpec['lights'],
    notes: [],
    unsupported: [],
    ...(draft.power_at && ids.has(draft.power_at) ? { power_at: draft.power_at } : {}),
    ...(draft.design ? { design: { ...draft.design, intent: draft.design.intent ?? '' } } : {}),
  }
}
