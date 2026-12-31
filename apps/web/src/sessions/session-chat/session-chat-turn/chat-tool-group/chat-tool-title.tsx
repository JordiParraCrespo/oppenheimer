import { type ChatToolCall, commandPurposeOf } from '@oppenheimer/frontend-consumer';

/**
 * How a call's line opens: for a command that said what it was for, those
 * words, in the ink of what a line is about, since the command after them is
 * there to check, not to read; else the call's own words.
 */
export function ChatToolTitle({ call, words }: { call: ChatToolCall; words: string }) {
  const purpose = commandPurposeOf(call);
  return purpose ? <span className="text-fg-muted">{purpose}</span> : words;
}
