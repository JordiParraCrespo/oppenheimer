/** Where the character at `offset`, or the last one, is drawn on the copy of the text under the field, which wraps as it does. */
function topOf(ruler: Node, offset: number): number {
  const at = Math.min(offset, (ruler.textContent?.length ?? 0) - 1);
  const range = document.createRange();
  range.setStart(ruler, at);
  range.setEnd(ruler, at + 1);
  return range.getBoundingClientRect().top;
}

/** Whether the caret is on the first or the last row of a field that wraps, so an arrow leaves it for the next line. */
export function caretOnRow(field: HTMLTextAreaElement, row: 'first' | 'last'): boolean {
  if (field.selectionStart !== field.selectionEnd) return false;
  const ruler = field.previousElementSibling?.firstChild;
  if (!ruler || field.value === '') return true;
  const edge = topOf(ruler, row === 'first' ? 0 : field.value.length);
  return Math.abs(topOf(ruler, field.selectionStart) - edge) < 2;
}
