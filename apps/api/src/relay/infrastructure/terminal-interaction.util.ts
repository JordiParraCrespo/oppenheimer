/**
 * Terminal protocol reports emitted automatically by xterm.js on attach,
 * focus/blur, mouse movement/scroll, or terminal queries — never human typing.
 * Stripping these before classifying an input frame ensures opening a session,
 * clicking Reply here, scrolling, or switching browser tabs never resets the
 * 30-minute idle clock.
 */
const TERMINAL_REPORT_SEQUENCE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matches ANSI/VT terminal report sequences intentionally
  /\x1b(?:\[(?:[IO]|<\d+;\d+;\d+[Mm]|M[\s\S]{3}|[?>=][0-9;]*c|\??\d+(?:;\d+)*[Rn])|\][^\x07\x1b]*(?:\x07|\x1b\\)|P[^\x1b]*\x1b\\)/g;

/**
 * Classifies one raw terminal input frame: whether it carries human keystrokes
 * (as opposed to automatic focus/mouse/DA/DSR/OSC/DCS protocol reports), and
 * whether those human bytes include a newline/CR submission.
 */
export function classifyTerminalInput(bytes: Buffer): { human: boolean; submitted: boolean } {
  if (bytes.byteLength === 0) return { human: false, submitted: false };
  const stripped = bytes.toString('latin1').replace(TERMINAL_REPORT_SEQUENCE, '');
  if (stripped.length === 0) return { human: false, submitted: false };
  return {
    human: true,
    submitted: stripped.includes('\r') || stripped.includes('\n'),
  };
}
