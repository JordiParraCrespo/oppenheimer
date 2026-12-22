import { parseVisual, type Visual } from '@oppenheimer/shared';

/**
 * `show_visual`: a bot draws a visual in the chat, a title and typed blocks
 * (`@oppenheimer/shared/schemas/visual`) the console draws with its own
 * charts. The spec rides on the call's data under this key; the step keeps
 * it, checked, for the chat's card. The model reads only the tool's words.
 */
export const VISUAL_DATA_KEY = 'visual';

/** Visuals one turn may draw: enough for an answer, never a wall of them. */
export const VISUALS_PER_TURN = 6;

/**
 * The visual a `show_visual` step holds, narrowed once: from the step's
 * stored column, or from the JSON its call's data carried, checked against
 * the one schema. Anything else reads as none.
 */
export function toVisual(raw: unknown): Visual | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (value === null || value === undefined) return null;
  const parsed = parseVisual(value);
  return parsed.ok ? parsed.visual : null;
}
