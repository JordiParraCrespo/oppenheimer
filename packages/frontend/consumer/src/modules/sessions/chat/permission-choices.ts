import type { PermissionChoiceKind } from '@oppenheimer/shared/sessions';
import type { ChatPermissionPrompt } from './permission-prompt';

/** One row of the permission card: the dialog's option it picks, and how the card words it. */
export interface PermissionChoice {
  /** The option's index in the agent's dialog, which its keys pick. */
  option: number;
  kind: PermissionChoiceKind;
  /** The agent's own words for it, without the yes or no they open with; none when the card's label says it all. */
  words: string | null;
}

/** A refusal that says no more than the card's own Deny. */
const PLAIN_REFUSAL = /^Deny$/;

/** Sentence case for words cut out of the agent's label. */
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The rows the card offers for a dialog: allowing first, then refusing,
 * each in the agent's order, and never a switch of the whole session's mode
 * (`mode`), which stays the terminal's to make. An "always" row keeps what
 * the agent says it would stop asking about ("Don't ask again for mkdir
 * commands in …"), so the person allows exactly what the agent offers.
 */
export function permissionChoices(prompt: ChatPermissionPrompt): PermissionChoice[] {
  const rank: Record<PermissionChoiceKind, number> = {
    once: 0,
    always: 1,
    decline: 2,
    deny: 3,
    back: 4,
    mode: 5,
  };
  return prompt.options
    .filter((option) => option.kind !== null && option.kind !== 'mode')
    .map((option) => {
      const kind = option.kind ?? 'mode';
      // The row says "Always allow" itself, so the agent's words go on from there.
      const rest = option.label
        .replace(/^(?:Yes|No),?\s*(?:and\s+)?/i, '')
        .replace(/^(?:always allow|allow always|allow(?= for\b))\b\s*/i, '')
        .trim();
      return {
        option: option.index,
        kind,
        // A step's "always" confirms the one picked before it, whose rule it says itself.
        words:
          (kind === 'always' && !prompt.step) || (kind === 'decline' && !PLAIN_REFUSAL.test(rest))
            ? capital(rest) || null
            : null,
      };
    })
    .sort((a, b) => rank[a.kind] - rank[b.kind] || a.option - b.option);
}

/** The choice Escape takes: refusing, or going back where that is all the dialog offers. */
export function dismissalOf(choices: readonly PermissionChoice[]): PermissionChoice | null {
  const of = (kind: PermissionChoiceKind) => choices.find((choice) => choice.kind === kind);
  return of('deny') ?? of('decline') ?? of('back') ?? null;
}
