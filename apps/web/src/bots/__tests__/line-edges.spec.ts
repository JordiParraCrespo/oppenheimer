import { afterEach, describe, expect, it, vi } from 'vitest';
import { caretOnRow } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-memory-editor/lib/line-edges';

/** A line of ten characters a row. What breaks this: an arrow that jumps out of the middle of a long fact. */
function lineAt(value: string, from: number, to = from) {
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    return { top: Math.floor(this.startOffset / 10) * 20 } as DOMRect;
  });
  const line = document.createElement('span');
  const ruler = line.appendChild(document.createElement('span'));
  ruler.append(value || '\u200b');
  const field = line.appendChild(document.createElement('textarea'));
  field.value = value;
  field.setSelectionRange(from, to);
  return { first: caretOnRow(field, 'first'), last: caretOnRow(field, 'last') };
}

describe('caretOnRow', () => {
  if (!('getBoundingClientRect' in Range.prototype)) {
    Object.assign(Range.prototype, { getBoundingClientRect: () => ({ top: 0 }) });
  }
  afterEach(() => vi.restoreAllMocks());
  const three = 'x'.repeat(25);

  it('is told by where the caret is drawn', () => {
    expect(lineAt(three, 4)).toEqual({ first: true, last: false });
    expect(lineAt(three, 14)).toEqual({ first: false, last: false });
    expect(lineAt(three, 25)).toEqual({ first: false, last: true });
    expect(lineAt('short', 2)).toEqual({ first: true, last: true });
  });

  it('is both on an empty line, and neither with text selected', () => {
    expect(lineAt('', 0)).toEqual({ first: true, last: true });
    expect(lineAt('short', 0, 5)).toEqual({ first: false, last: false });
  });
});
