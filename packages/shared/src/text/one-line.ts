/** `text` on one line: every run of spaces, tabs and line breaks is one space, and none is at an end. */
export function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
