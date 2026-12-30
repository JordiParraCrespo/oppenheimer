import { type BotMailDraft, botMailDraftSchema } from '@oppenheimer/shared';

/** The key a draft call's data carries the draft it saved under, as JSON. */
export const MAIL_DRAFT_DATA_KEY = 'mailDraft';

/**
 * The draft a mail step holds, narrowed once: from the step's stored column,
 * or from the JSON its call's data carried. Anything else reads as none.
 */
export function toMailDraft(raw: unknown): BotMailDraft | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = botMailDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
