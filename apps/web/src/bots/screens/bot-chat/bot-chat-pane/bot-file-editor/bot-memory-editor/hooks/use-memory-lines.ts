import type { BotMemoryTier } from '@oppenheimer/shared/schemas/bot';
import { type ClipboardEvent, type FocusEvent, type KeyboardEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  addedLine,
  type MemoryDraft,
  type MemoryRow,
  movedLine,
  pastedFacts,
  removedLine,
  typedLine,
} from '../../../lib/memory-draft';
import { caretOnRow } from '../lib/line-edges';
import type { useMemoryDraft } from './use-memory-draft';

type Field = HTMLTextAreaElement;

/**
 * The memory's lines typed as one document: Enter makes a fact, Backspace at
 * the start of one joins it to the line before, the arrows go from line to
 * line, pasted lines are a fact each, and undo takes back any of it.
 */
export function useMemoryLines(memory: ReturnType<typeof useMemoryDraft>, botId: string) {
  const { rows, page, change } = memory;
  const fields = useRef(new Map<string, Field>());
  const [at, setAt] = useState<string | null>(null);
  const isOwn = (row: MemoryRow) => !row.fact?.isSharedWith(botId);
  const own = [...rows.profile, ...rows.log].filter(isOwn);
  const current = own.find((row) => row.id === at);

  const focus = (id: string | undefined, caret: number) => {
    const field = id ? fields.current.get(id) : undefined;
    field?.focus();
    field?.setSelectionRange(caret, caret);
  };
  const above = (row: MemoryRow) => rows[row.tier][rows[row.tier].indexOf(row) - 1];

  /** Drawn at once, so the caret can go to a line that was not there. */
  const redraw = (next: MemoryDraft, id: string | undefined, caret: number) => {
    flushSync(() => change(next));
    focus(id, caret);
  };

  /** `texts` in place of what is selected in the line: the first stays in it, each other is a line of its own. */
  const breakLine = (row: MemoryRow, field: Field, texts: readonly string[]) => {
    const [first = '', ...rest] = texts;
    const before = field.value.slice(0, field.selectionStart);
    const after = field.value.slice(field.selectionEnd);
    const last = rest.at(-1);
    // Enter at the start of a line makes room above it; the line stays the fact it was.
    if (rest.length === 1 && first + last === '' && before === '' && after !== '') {
      const id = crypto.randomUUID();
      const next = addedLine(page(), id, { content: '', tier: row.tier }, above(row)?.id ?? null);
      return redraw(next, id, 0);
    }
    let { draft } = page();
    const { facts } = page();
    let under = row.id;
    draft = typedLine({ facts, draft }, row.id, before + first + (rest.length === 0 ? after : ''));
    rest.forEach((text, index) => {
      const id = crypto.randomUUID();
      const content = index === rest.length - 1 ? text + after.trimStart() : text;
      draft = addedLine({ facts, draft }, id, { content, tier: row.tier }, under);
      under = id;
    });
    redraw(draft, under, last === undefined ? (before + first).length : last.length);
  };

  /** The line is gone and what it said is at the end of the one before. */
  const joinLine = (row: MemoryRow) => {
    const to = above(row);
    const next = removedLine(page(), row.id, to?.id ?? null);
    if (row.content === '') {
      const near = own[own.indexOf(row) - 1];
      const from = own[own.indexOf(row) + 1];
      return redraw(next, (near ?? from)?.id, near?.content.length ?? 0);
    }
    if (!to || !isOwn(to)) return;
    const { facts } = page();
    const joined = typedLine({ facts, draft: next }, to.id, to.content + row.content);
    redraw(joined, to.id, to.content.length);
  };

  /** Whether the arrow left the line. */
  const leaveLine = (row: MemoryRow, field: Field, key: string): boolean => {
    const { selectionStart: start, selectionEnd: end, value } = field;
    const place = own.indexOf(row);
    const [before, after] = [own[place - 1], own[place + 1]];
    if (key === 'ArrowUp' && before && caretOnRow(field, 'first')) {
      focus(before.id, Math.min(start, before.content.length));
    } else if (key === 'ArrowDown' && after && caretOnRow(field, 'last')) {
      focus(after.id, Math.min(start, after.content.length));
    } else if (key === 'ArrowLeft' && before && end === 0) focus(before.id, before.content.length);
    else if (key === 'ArrowRight' && after && start === value.length) focus(after.id, 0);
    else return false;
    return true;
  };

  /** Save, undo and redo, wherever in the document the focus is. */
  const shortcut = (event: KeyboardEvent): boolean => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    if (key === 's') memory.save();
    else if (key === 'y' || (key === 'z' && event.shiftKey)) memory.redoStep();
    else if (key === 'z') memory.undoStep();
    else return false;
    return true;
  };

  const press = (row: MemoryRow, event: KeyboardEvent<Field>): boolean => {
    const field = event.currentTarget;
    const bare = !(event.shiftKey || event.metaKey || event.ctrlKey || event.altKey);
    if (event.key === 'Enter') {
      if (field.value.trim() !== '') breakLine(row, field, ['', '']);
      return true;
    }
    if (event.key === 'Backspace' && field.selectionEnd === 0) {
      joinLine(row);
      return true;
    }
    return bare && leaveLine(row, field, event.key);
  };

  return {
    /** The part of the document the caret is in, or was last. */
    part: current?.tier ?? null,
    field: (row: MemoryRow) => ({
      ref: (field: Field | null) => {
        if (field) fields.current.set(row.id, field);
        return () => void fields.current.delete(row.id);
      },
      onFocus: () => setAt(row.id),
      // A line left empty was not wanted. Another window is no leaving.
      onBlur: ({ relatedTarget }: FocusEvent<Field>) => {
        if (row.fact || row.content.trim() !== '' || !relatedTarget) return;
        change(removedLine(page(), row.id, above(row)?.id ?? null), `leave ${row.id}`);
      },
      onChange: ({ target }: { target: Field }) => {
        const word = target.value.trim().split(/\s+/).length;
        change(typedLine(page(), row.id, target.value), `${row.id} ${word}`);
      },
      onKeyDown: (event: KeyboardEvent<Field>) => {
        if (event.nativeEvent.isComposing) return;
        if (shortcut(event) || press(row, event)) event.preventDefault();
      },
      onPaste: (event: ClipboardEvent<Field>) => {
        const pasted = event.clipboardData.getData('text/plain');
        const texts = pastedFacts(pasted);
        if (texts.length < 2) return;
        event.preventDefault();
        breakLine(row, event.currentTarget, texts);
      },
    }),
    /** A new fact under the line the caret is in, or at the top of `tier`. */
    add: (tier?: BotMemoryTier) => {
      const id = crypto.randomUUID();
      const under = tier ? undefined : current;
      const line = { content: '', tier: tier ?? under?.tier ?? 'profile' };
      redraw(addedLine(page(), id, line, under?.id ?? null), id, 0);
    },
    /** The line in the other part, at the end nearest to where it was. */
    move: (tier: BotMemoryTier) => {
      if (!current) return;
      const caret = fields.current.get(current.id)?.selectionStart ?? 0;
      const after = tier === 'profile' ? (rows.profile.at(-1)?.id ?? null) : null;
      redraw(movedLine(page(), current.id, tier, after), current.id, caret);
    },
  };
}
