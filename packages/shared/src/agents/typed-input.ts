import type { CodingAgentInput } from './definition.js';

/** What every agent CLI here takes: Enter to send, Escape to interrupt, 200 ms. */
export const TYPED_INPUT: CodingAgentInput = Object.freeze({
  submit: '\r',
  stop: '\u001b',
  pasteGapMs: 200,
});

/**
 * `TYPED_INPUT` for a CLI whose prompt takes an Enter that comes soon after
 * typed keys for a newline in a paste: every message goes bracketed, one line
 * too (`CodingAgentInput.bracketed`).
 */
export const BRACKETED_INPUT: CodingAgentInput = Object.freeze({ ...TYPED_INPUT, bracketed: true });
