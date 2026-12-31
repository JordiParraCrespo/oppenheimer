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

const OTHERS_KEYS = 'input, textarea, select, [contenteditable="true"], [role="alertdialog"]';

/** What stands before the selection, and after it. */
const around = ({ value, selectionStart, selectionEnd }: Field): [string, string] => [
  value.slice(0, selectionStart),
  value.slice(selectionEnd),
];

const wordsIn = (text: string) => text.trim().split(/\s+/).length;

/**
 * The memory's lines typed as one document: Enter makes a fact, Backspace at
 * the start of one joins it to the line before, the arrows go from line to
 * line, pasted lines are a fact each, and undo takes back any of it. A fact
 * another bot keeps is gone through with the arrows, and nothing else.
 */
export function useMemoryLines(
  { rows, rowsNow, page, change, undo, redo }: ReturnType<typeof useMemoryDraft>,
  botId: string,
) {
  const fields = useRef(new Map<string, Field>());
  const [at, setAt] = useState<string | null>(null);
  const isOwn = (row: MemoryRow) => !row.fact?.isSharedWith(botId);
  const current = [...rows.profile, ...rows.log].find((row) => row.id === at);
  // Null for a fact another bot keeps, which is not moved from here.
  const part = current && isOwn(current) ? current.tier : null;

  /** The line of `id` as it is at this moment, with every line of the document and those of its part. */
  const lineOf = (id: string) => {
    const { profile, log } = rowsNow();
    const all = [...profile, ...log];
    const row = all.find((each) => each.id === id);
    if (!row) return null;
    const part = row.tier === 'profile' ? profile : log;
    return { row, all, above: part[part.indexOf(row) - 1] };
  };

  const focus = (id: string | undefined, caret: number) => {
    const field = id ? fields.current.get(id) : undefined;
    field?.focus();
    field?.setSelectionRange(caret, caret);
  };

  /** Drawn at once, so the caret can go to a line that was not there. */
  const redraw = (next: MemoryDraft, id: string | undefined, caret: number) => {
    flushSync(() => change(next));
    focus(id, caret);
  };

  /** New lines, the first under `under`; `next` is the document they are added to. */
  const addAll = (
    next: MemoryDraft,
    lines: string[],
    tier: BotMemoryTier,
    under: string | null,
  ) => {
    const { facts } = page();
    let draft = next;
    let last = under;
    for (const content of lines) {
      const id = crypto.randomUUID();
      draft = addedLine({ facts, draft }, id, { content, tier }, last);
      last = id;
    }
    return { draft, last };
  };

  /** `texts` put between the two ends of the line: the first stays in it, each other is a line of its own. */
  const breakLine = (id: string, [before, after]: [string, string], texts: readonly string[]) => {
    const line = lineOf(id);
    if (!line) return;
    const [first = '', ...rest] = texts;
    const { tier } = line.row;
    // Whole lines put at the start of one go above it: it stays the fact it was.
    if (before === '' && after !== '' && rest.at(-1) === '') {
      const lines = texts.slice(0, -1);
      const kept = typedLine(page(), id, after);
      const { draft, last } = addAll(kept, lines, tier, line.above?.id ?? null);
      return redraw(draft, last ?? undefined, lines.at(-1)?.length ?? 0);
    }
    const end = rest.at(-1);
    const lines = rest.map((text, index) =>
      index === rest.length - 1 ? text + after.trimStart() : text,
    );
    const typed = typedLine(page(), id, before + first + (end === undefined ? after : ''));
    const { draft, last } = addAll(typed, lines, tier, id);
    redraw(draft, last ?? undefined, end === undefined ? (before + first).length : end.length);
  };

  /** The line is gone and what it said is at the end of the one before. */
  const joinLine = (id: string) => {
    const line = lineOf(id);
    if (!line) return;
    const { row, all, above } = line;
    const next = removedLine(page(), id, above?.id ?? null);
    if (row.content === '') {
      const near = all[all.indexOf(row) - 1];
      const from = all[all.indexOf(row) + 1];
      return redraw(next, (near ?? from)?.id, near?.content.length ?? 0);
    }
    if (!above || !isOwn(above)) return;
    const joined = typedLine(
      { facts: page().facts, draft: next },
      above.id,
      above.content + row.content,
    );
    redraw(joined, above.id, above.content.length);
  };

  /** Whether the arrow left the line. */
  const leaveLine = (id: string, field: Field, key: string): boolean => {
    const line = lineOf(id);
    if (!line) return false;
    const { selectionStart: start, selectionEnd: end, value } = field;
    const place = line.all.indexOf(line.row);
    const [before, after] = [line.all[place - 1], line.all[place + 1]];
    if (key === 'ArrowUp' && before && caretOnRow(field, 'first')) {
      focus(before.id, Math.min(start, before.content.length));
    } else if (key === 'ArrowDown' && after && caretOnRow(field, 'last')) {
      focus(after.id, Math.min(start, after.content.length));
    } else if (key === 'ArrowLeft' && before && end === 0) focus(before.id, before.content.length);
    else if (key === 'ArrowRight' && after && start === value.length) focus(after.id, 0);
    else return false;
    return true;
  };

  /** Undo or redo. The line keeps the caret, or gives it to the nearest one above when it goes. */
  const step = (take: () => void) => {
    const ids = lineOf(at ?? '')?.all.map((row) => row.id) ?? [];
    const place = ids.indexOf(at ?? '');
    flushSync(take);
    if (document.activeElement !== document.body) return;
    const above = ids.slice(0, Math.max(place, 0)).reverse();
    const near = [at ?? '', ...above, ...ids].find((id) => fields.current.has(id));
    focus(near, fields.current.get(near ?? '')?.value.length ?? 0);
  };

  return {
    /** The line the caret is in, or was last. */
    at: current?.id ?? null,
    /** The part that line is in, when it can be moved to the other. */
    part,
    /** Whether a key pressed at `target` is this document's: not one typed into another field, or at a question over it. */
    hears: (target: EventTarget | null) =>
      !(target instanceof Element) ||
      !target.closest(OTHERS_KEYS) ||
      [...fields.current.values()].some((field) => field === target),
    undo: () => step(undo),
    redo: () => step(redo),
    /** What a line answers with, the same functions from one keystroke to the next. */
    on: {
      mount: (id: string, field: Field) => {
        fields.current.set(id, field);
        return () => void fields.current.delete(id);
      },
      focus: setAt,
      blur: (id: string, { relatedTarget, currentTarget }: FocusEvent<Field>) => {
        const line = lineOf(id);
        // Another window is no leaving.
        if (!line || !relatedTarget) return;
        const { row, above } = line;
        // A line left empty was not wanted, and a space at a fact's end is no change of it.
        if (!row.fact && row.content.trim() === '') {
          change(removedLine(page(), id, above?.id ?? null), `leave ${id}`);
        } else if (row.fact && currentTarget.value.trim() === row.fact.content && isOwn(row)) {
          if (row.content !== row.fact.content) {
            change(typedLine(page(), id, row.fact.content), `leave ${id}`);
          }
        }
      },
      change: (id: string, value: string) => {
        const [first = '', ...rest] = value.split('\n');
        // A phone's keyboard may write the line break itself, with no key for it.
        const end = rest.pop();
        const was = lineOf(id)?.row.content;
        if (end !== undefined && !was?.includes('\n')) {
          // Put in front of what was there, it leaves that the fact it was.
          const lines = [...rest, ''];
          return end === was
            ? breakLine(id, ['', end], [first, ...lines])
            : breakLine(id, [first, end], ['', ...lines]);
        }
        change(typedLine(page(), id, value), `${id} ${wordsIn(value)}`);
      },
      press: (id: string, event: KeyboardEvent<Field>) => {
        if (event.nativeEvent.isComposing) return;
        const field = event.currentTarget;
        const held = event.shiftKey || event.metaKey || event.ctrlKey || event.altKey;
        const own = !field.readOnly;
        if (own && event.key === 'Enter') {
          if (field.value.trim() !== '') breakLine(id, around(field), ['', '']);
        } else if (own && event.key === 'Backspace' && field.selectionEnd === 0) joinLine(id);
        else if (held || !leaveLine(id, field, event.key)) return;
        event.preventDefault();
      },
      paste: (id: string, event: ClipboardEvent<Field>) => {
        const field = event.currentTarget;
        const pasted = event.clipboardData.getData('text/plain');
        const texts = pastedFacts(pasted);
        const whole = /\n\s*$/.test(pasted) && field.value.slice(field.selectionEnd) !== '';
        if (field.readOnly || texts.length + Number(whole) < 2) return;
        event.preventDefault();
        breakLine(id, around(field), whole ? [...texts, ''] : texts);
      },
    },
    /** A new fact under the line the caret is in, or at the top of `tier`. */
    add: (tier?: BotMemoryTier) => {
      const under = tier ? undefined : current;
      const { draft, last } = addAll(
        page().draft,
        [''],
        tier ?? under?.tier ?? 'profile',
        under?.id ?? null,
      );
      redraw(draft, last ?? undefined, 0);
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
