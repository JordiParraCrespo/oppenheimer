import { type ChatFeedbackDraft, readFeedbackDraft } from '@oppenheimer/frontend-consumer';
import type { Terminal } from '@xterm/xterm';
import { screenRows } from './screen-rows';
import { watchScreen } from './screen-watch';

/**
 * Reads the card of drafted feedback Claude Code shows over its input box as
 * output lands, and hands it to `onFeedback` (`readFeedbackDraft`): none once
 * it is gone. Only the screen's rows are read, never the scrollback.
 */
export function bindFeedbackDraft(
  term: Terminal,
  onFeedback: (feedback: ChatFeedbackDraft | null) => void,
): () => void {
  const stop = watchScreen(term, () => onFeedback(readFeedbackDraft(screenRows(term))));
  return () => {
    stop();
    onFeedback(null);
  };
}
