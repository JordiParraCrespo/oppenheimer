/**
 * Terminal protocol reports emitted automatically by xterm.js on attach,
 * focus/blur, mouse movement/scroll, or terminal queries — never human typing.
 * Opening a session, scrolling or switching browser tabs sends them, so they
 * neither reset a session's idle clock nor are kept for a lost connection.
 */
const TERMINAL_REPORT_SEQUENCE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matches ANSI/VT terminal report sequences intentionally
  /\x1b(?:\[(?:[IO]|<\d+;\d+;\d+[Mm]|M[\s\S]{3}|[?>=][0-9;]*c|\??\d+(?:;\d+)*[Rn]|\??\d+;\d+\$y|[468];\d+;\d+t|\?\d+u)|\][^\x07\x1b]*(?:\x07|\x1b\\)|P[^\x1b]*\x1b\\)/g;

/** What a person typed of one input frame: the terminal's own reports left out. */
export function withoutTerminalReports(input: string): string {
  return input.replace(TERMINAL_REPORT_SEQUENCE, '');
}
