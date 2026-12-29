import { withoutTerminalReports } from '@oppenheimer/shared/protocol';

/**
 * Classifies one raw terminal input frame: whether it carries human keystrokes
 * (as opposed to automatic focus/mouse/DA/DSR/DECRPM/XTWINOPS/OSC/DCS protocol
 * reports), and whether those human bytes include a newline/CR submission.
 */
export function classifyTerminalInput(bytes: Buffer): { human: boolean; submitted: boolean } {
  if (bytes.byteLength === 0) return { human: false, submitted: false };
  // SessionStream encodes `term.onData` with UTF-8, so wide-terminal X10 mouse
  // coordinates (>= 96) arrive as 2-byte UTF-8 codepoints.
  const stripped = withoutTerminalReports(bytes.toString('utf8'));
  if (stripped.length === 0) return { human: false, submitted: false };
  return {
    human: true,
    submitted: stripped.includes('\r') || stripped.includes('\n'),
  };
}
