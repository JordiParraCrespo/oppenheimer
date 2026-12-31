import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown';
import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  findClusterBreak,
  type Line,
  type StateCommand,
  type Transaction,
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { formattedMarkdown, inTypedBlock } from './formatted-markdown';
import { type BlockStyle, INLINE_STYLES, type InlineStyle, type TextStyle } from './text-styles';

const BLOCK_SIGNS = /^([ \t]*)(#{1,6}[ \t]+|[-*+][ \t]+|\d{1,9}[.)][ \t]+)?/;
const INLINE_SIGN: Record<InlineStyle, string> = { bold: '**', italic: '*' };
const INLINE_NODE: Record<InlineStyle, string> = { bold: 'StrongEmphasis', italic: 'Emphasis' };

/** The tree the file is drawn from, which reaches further than the editor's own parse. */
function drawnTree(state: EditorState): Tree {
  return state.field(formattedMarkdown).tree;
}

/** The signs of words that are bold and italic. */
const BOTH_SIGNS = '***';
const EMPHASIS: ReadonlySet<string> = new Set(Object.values(INLINE_NODE));

const HEADING_SIGN: Partial<Record<BlockStyle, string>> = { h1: '# ', h2: '## ', h3: '### ' };

function blockOf(sign: string): BlockStyle | null {
  if (sign === '') return 'text';
  if (sign.startsWith('#')) {
    const level = sign.trim().length;
    if (level === 1) return 'h1';
    if (level === 2) return 'h2';
    return level === 3 ? 'h3' : null;
  }
  return /^\d/.test(sign) ? 'numbers' : 'bullets';
}

function openingOf(line: Line): { indent: string; sign: string } {
  const [, indent = '', sign = ''] = BLOCK_SIGNS.exec(line.text) ?? [];
  return { indent, sign };
}

const listed = (sign: string): boolean => sign !== '' && !sign.startsWith('#');

/** The dashes or equals signs that make the line above them a heading. */
const UNDERLINE = /^\s*(-+|=+)\s*$/;

/** Whether a line is in a block drawn as typed: asked at its words, since a block in an item starts after the indent. */
const typedLine = (state: EditorState, line: Line): boolean =>
  inTypedBlock(drawnTree(state), line.from + (line.text.length - line.text.trimStart().length));

/** The line under a list item or a heading and all its words: an item may be written over several lines. */
function lineUnder(state: EditorState, line: Line): Line | null {
  const item = listed(openingOf(line).sign);
  for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
    const next = state.doc.line(number);
    const more =
      item &&
      next.length > 0 &&
      openingOf(next).sign === '' &&
      !UNDERLINE.test(next.text) &&
      !typedLine(state, next);
    if (!more) return next;
  }
  return null;
}

/**
 * Whether a line is a heading or a bullet with words, which start something
 * new right under a paragraph. Any other gets an empty line: most would be read
 * with the paragraph's words, and a fence or a rule loses nothing by it. A
 * bullet four spaces in is read with them too, but an empty line would make it
 * code.
 */
function startsAnew(line: Line): boolean {
  const { indent, sign } = openingOf(line);
  if (sign.startsWith('#')) return true;
  return blockOf(sign) === 'bullets' && line.length > indent.length + sign.length;
}

interface Change {
  from: number;
  to: number;
  insert: string;
}

/** The empty line that keeps what is under a line, whose sign goes, out of its words. */
function gapUnder(state: EditorState, line: Line): Change[] {
  const under = lineUnder(state, line);
  if (under === null || under.length === 0 || startsAnew(under)) return [];
  return [{ from: under.from - 1, to: under.from - 1, insert: '\n' }];
}

/**
 * Takes a line's bullet, number or heading off, with the empty lines that
 * make its words a paragraph of their own: without them the bot would read
 * them as the end of what is above, or the start of what is below.
 */
function withoutOpening(state: EditorState, line: Line): Change[] {
  const { indent, sign } = openingOf(line);
  if (sign === '') return [];
  const above = line.number > 1 && state.doc.line(line.number - 1).length > 0;
  const words = line.from + indent.length + sign.length;
  const changes = [{ from: line.from, to: words, insert: above ? '\n' : '' }];
  return words < line.to ? [...changes, ...gapUnder(state, line)] : changes;
}

function pickedLines(state: EditorState): Line[] {
  const { from, to } = state.selection.main;
  const lines: Line[] = [];
  for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
    // Between paragraphs there is an empty line; alone, it is where the style starts.
    if (line.length > 0 || from === to) lines.push(line);
    if (line.to >= to) return lines;
  }
}

/** Makes the picked lines `style`, or plain text again where all of them already are. */
export function setBlock(style: BlockStyle): StateCommand {
  return ({ state, dispatch }) => {
    const lines = pickedLines(state).filter((line) => !typedLine(state, line));
    if (lines.length === 0) return false;
    const undo = lines.every((line) => blockOf(openingOf(line).sign) === style);
    const target = undo ? 'text' : style;
    const signed = lines.filter((line) => openingOf(line).sign !== '');
    const picked = new Set(signed.map((line) => line.from));
    const changes = lines.flatMap((line, index) => {
      if (target === 'text')
        // Between two picked lines the lower one brings the empty line, where it has a sign to lose.
        return withoutOpening(state, line).filter(
          ({ from, to }) => from === line.from || !picked.has(to + 1),
        );
      const { indent, sign } = openingOf(line);
      // What is under a heading is apart from it; under an item it would be the item's.
      const gap = sign.startsWith('#') && !HEADING_SIGN[target] ? gapUnder(state, line) : [];
      let insert = HEADING_SIGN[target] ?? '';
      if (target === 'bullets') insert = `${indent}- `;
      if (target === 'numbers') insert = `${indent}${index + 1}. `;
      return [
        { from: line.from, to: line.from + indent.length + sign.length, insert },
        ...gap.filter(({ to }) => !lines.some((other) => other.from === to + 1)),
      ];
    });
    const set = state.changes(changes);
    // At the end of its words the caret stays there, above the empty line put under them.
    const ends = new Set(changes.filter(({ from, to }) => from === to).map(({ from }) => from));
    const moved = (at: number) =>
      set.mapPos(at, ends.has(at) && at !== state.doc.lineAt(at).from ? -1 : 1);
    dispatch(
      state.update({
        changes: set,
        selection: EditorSelection.single(
          moved(state.selection.main.anchor),
          moved(state.selection.main.head),
        ),
        scrollIntoView: true,
        userEvent: 'input.format',
      }),
    );
    return true;
  };
}

interface Span {
  from: number;
  to: number;
}

/** The picked words, line by line: past what opens a line, and never a space at an end, where a sign would show. */
function pickedWords(state: EditorState): Span[] {
  const { main } = state.selection;
  if (main.empty) {
    const word = state.wordAt(main.head) ?? main;
    return [{ from: word.from, to: word.to }];
  }
  return pickedLines(state).flatMap((line) => {
    const { indent, sign } = openingOf(line);
    const start = Math.max(main.from, line.from + indent.length + sign.length);
    const text = state.sliceDoc(start, Math.min(main.to, line.to));
    if (start >= main.to || text.trim() === '') return [];
    return [
      {
        from: start + (text.length - text.trimStart().length),
        to: start + text.trimEnd().length,
      },
    ];
  });
}

/** The stretch of inline code that `at` is inside of, where every sign is a letter. */
function codeAround(state: EditorState, at: number): Span | null {
  let node: SyntaxNode | null = drawnTree(state).resolveInner(at);
  while (node && node.name !== 'InlineCode') node = node.parent;
  return node && node.from < at && at < node.to ? node : null;
}

/** `span` with the whole of any code it starts or ends in: a style goes round code, never into it. */
function roundCode(state: EditorState, { from, to }: Span): Span {
  return {
    from: codeAround(state, from)?.from ?? from,
    to: codeAround(state, to)?.to ?? to,
  };
}

/** One more picked line: one stretch with the line before where the same code goes on over both. */
function withoutOverlap(spans: Span[], { from, to }: Span): Span[] {
  const last = spans.at(-1);
  if (!last || from >= last.to) return [...spans, { from, to }];
  return [...spans.slice(0, -1), { from: last.from, to: Math.max(last.to, to) }];
}

/** The stretches of `name` (bold, italic) that `span` is in or reaches into. */
function styledIn(state: EditorState, span: Span, name: string): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  drawnTree(state).iterate({
    from: span.from,
    to: span.to,
    enter: (ref) => {
      if (ref.name === name) found.push(ref.node);
    },
  });
  return found;
}

/** Where the signs right before `at` begin; `at` itself where there are none. */
function beforeSigns(state: EditorState, at: number): number {
  let start = at;
  for (const range of [...state.field(formattedMarkdown).hidden].reverse())
    if (range.kind === 'inline' && range.to === start) start = range.from;
  return start;
}

/**
 * Where what is typed next is out of `styles`, for a caret at the end of a
 * stretch that has one of them: past its signs. Null anywhere else, the middle
 * of a word whose end alone is plain included. Where bold and italic end
 * together the inner one ends alone, and the outer one takes it along: to stay
 * in the inner one the caret would stand in half of a hidden sign, where the
 * browser keeps none.
 */
function pastStyles(state: EditorState, styles: readonly InlineStyle[]): number | null {
  const { head } = state.selection.main;
  const end = beforeSigns(state, head);
  const ending: SyntaxNode[] = [];
  for (
    let node: SyntaxNode | null = drawnTree(state).resolveInner(end, -1);
    node;
    node = node.parent
  )
    if (EMPHASIS.has(node.name) && node.to >= end && onlySigns(state, end, node.to))
      ending.push(node);
  const ended = ending.filter((node) => styles.some((style) => INLINE_NODE[style] === node.name));
  const outer = ending.at(-1);
  if (ended.length === 0 || !outer) return null;
  if ((state.wordAt(outer.to)?.to ?? outer.to) > outer.to) return null;
  return Math.max(head, ...ended.map((node) => node.to));
}

/**
 * Ends `styles` where the caret is at the end of their words. Spaces typed
 * there go past the signs, since with them before a closing sign markdown
 * reads no style at all. Null where the caret is not at such an end.
 */
function endStyles(state: EditorState, styles: readonly InlineStyle[]): Transaction | null {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const typed = line.text.slice(0, head - line.from);
  const spaces = typed.slice(typed.trimEnd().length);
  if (spaces === '' || state.sliceDoc(head, head + 1) !== '*') {
    const past = pastStyles(state, styles);
    if (past === null) return null;
    return state.update({ selection: EditorSelection.cursor(past), scrollIntoView: true });
  }
  // Before a stretch of its own the sign opens, and ends nothing.
  let next: SyntaxNode | null = drawnTree(state).resolveInner(head, 1);
  while (next && !EMPHASIS.has(next.name)) next = next.parent;
  if (next?.from === head) return null;
  const from = head - spaces.length;
  const without = state.update({ changes: { from, to: head } }).state;
  const past = pastStyles(without, styles);
  if (past === null || past === from) return null;
  const at = past + spaces.length;
  return state.update({
    changes: [
      { from, to: head },
      { from: at, insert: spaces },
    ],
    selection: EditorSelection.cursor(at),
    scrollIntoView: true,
    userEvent: 'input.format',
  });
}

/** Where a caret just inside the start of a style goes to be before its signs. Null anywhere else. */
function beforeStyle(state: EditorState): number | null {
  const { head } = state.selection.main;
  const start = beforeSigns(state, head);
  if (start === head) return null;
  let node: SyntaxNode | null = drawnTree(state).resolveInner(start, 1);
  while (node && node.from === start && node.to <= head) node = node.parent;
  return node?.from === start ? start : null;
}

/** The caret between a style's signs with nothing typed yet: the change that takes this one's off. */
function withoutEmptyStyle(state: EditorState, sign: string): ChangeSpec | null {
  const { head } = state.selection.main;
  if (codeAround(state, head)) return null;
  const line = state.doc.lineAt(head);
  const [opening] = /\**$/.exec(line.text.slice(0, head - line.from)) ?? [''];
  const [closing] = /^\**/.exec(line.text.slice(head - line.from)) ?? [''];
  if (opening !== closing || (opening !== sign && opening !== BOTH_SIGNS)) return null;
  return { from: head - sign.length, to: head + sign.length };
}

/** The same for whichever of bold and italic is on there, both included. */
function withoutEmptyStyles(state: EditorState): ChangeSpec | null {
  const signs = [BOTH_SIGNS, ...Object.values(INLINE_SIGN)];
  return signs.map((sign) => withoutEmptyStyle(state, sign)).find(Boolean) ?? null;
}

/**
 * Bold or italic on the picked words, or on the one the caret is in; off where
 * all of them have it. At the end of a styled stretch, or in one with nothing
 * in it yet, it ends that style: what is typed next is without it.
 */
export function toggleInline(style: InlineStyle): StateCommand {
  return ({ state, dispatch }) => {
    const { main } = state.selection;
    const sign = INLINE_SIGN[style];
    if (main.empty && !inTypedBlock(drawnTree(state), main.head)) {
      const ended = endStyles(state, [style]);
      if (ended) {
        dispatch(ended);
        return true;
      }
      const emptied = withoutEmptyStyle(state, sign);
      if (emptied) {
        dispatch(state.update({ changes: emptied, userEvent: 'input.format' }));
        return true;
      }
    }
    const spans = pickedWords(state)
      .filter((span) => !inTypedBlock(drawnTree(state), span.from))
      .map((span) => roundCode(state, span))
      .reduce(withoutOverlap, [])
      .map((span) => ({ span, styled: styledIn(state, span, INLINE_NODE[style]) }));
    if (spans.length === 0) return false;
    const off = spans.every(({ span, styled }) =>
      styled.some((node) => node.from <= span.from && node.to >= span.to),
    );
    const changes: ChangeSpec[] = spans.flatMap(({ span, styled }) => {
      // Signs inside the new ones would close them early.
      const old = styled.flatMap((node) =>
        node.getChildren('EmphasisMark').map(({ from, to }) => ({ from, to })),
      );
      if (off) return old;
      const from = Math.min(span.from, ...styled.map((node) => node.from));
      const to = Math.max(span.to, ...styled.map((node) => node.to));
      return [{ from, insert: sign }, ...old, { from: to, insert: sign }];
    });
    const set = state.changes(changes);
    const first = spans[0]?.span.from ?? main.from;
    const last = spans.at(-1)?.span.to ?? main.to;
    const started = first === last && !off;
    const caret = started
      ? main.head + sign.length
      : set.mapPos(main.head, main.head === last ? -1 : 1);
    dispatch(
      state.update({
        changes: set,
        selection: main.empty
          ? EditorSelection.cursor(caret)
          : EditorSelection.range(set.mapPos(first, 1), set.mapPos(last, -1)),
        userEvent: 'input.format',
      }),
    );
    return true;
  };
}

export function styleCommand(style: TextStyle): StateCommand {
  return style === 'bold' || style === 'italic' ? toggleInline(style) : setBlock(style);
}

function clearOpening(state: EditorState, line: Line): ReturnType<EditorState['update']> {
  const changes = withoutOpening(state, line);
  return state.update({
    changes,
    selection: EditorSelection.cursor(line.from + (changes[0]?.insert.length ?? 0)),
    scrollIntoView: true,
    userEvent: 'delete.backward',
  });
}

const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false });

/**
 * Enter as a person who sees formatted text means it: the next item in a list,
 * out of the list on an empty item, else a new paragraph, which in the file is
 * an empty line between the two. At the end of bold or italic words it ends
 * them first, or their closing signs would go down with the caret; at their
 * start it takes the opening signs along; signs with nothing typed between them
 * go.
 */
export const newParagraph: StateCommand = (target) => {
  const { dispatch } = target;
  let { state } = target;
  if (inTypedBlock(drawnTree(state), state.selection.main.head)) return false;
  const emptied = state.selection.main.empty ? withoutEmptyStyles(state) : null;
  if (emptied) {
    const plain = state.update({ changes: emptied, userEvent: 'input.format' });
    dispatch(plain);
    state = plain.state;
  }
  const start = state.selection.main.empty ? beforeStyle(state) : null;
  if (start !== null) {
    const before = state.update({ selection: EditorSelection.cursor(start) });
    dispatch(before);
    state = before.state;
  }
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const { indent, sign } = openingOf(line);
  if (listed(sign) && main.empty && line.length === indent.length + sign.length) {
    dispatch(clearOpening(state, line));
    return true;
  }
  const ended = main.empty ? endStyles(state, INLINE_STYLES) : null;
  if (ended && (ended.docChanged || ended.newSelection.main.head !== main.head)) {
    dispatch(ended);
    state = ended.state;
  }
  if (continueMarkup({ state, dispatch })) return true;
  dispatch(
    state.update(state.replaceSelection(line.length === 0 ? '\n' : '\n\n'), {
      scrollIntoView: true,
      userEvent: 'input',
    }),
  );
  return true;
};

/** Whether hidden signs, side by side, are all there is from `from` to `to`. */
function onlySigns(state: EditorState, from: number, to: number): boolean {
  let at = from;
  for (const range of state.field(formattedMarkdown).hidden)
    if (range.kind === 'inline' && range.from === at && range.to <= to) at = range.to;
  return at === to;
}

/** What goes with the letter from `from` to `to`: every style it was the last letter of. */
function emptiedBy(state: EditorState, from: number, to: number) {
  let emptied = { from, to };
  let style: SyntaxNode | null = drawnTree(state).resolveInner(from, 1);
  while (style && onlySigns(state, style.from, from) && onlySigns(state, to, style.to)) {
    emptied = { from: style.from, to: style.to };
    style = style.parent;
  }
  return emptied;
}

/**
 * Backspace over what is hidden: at a line's start it takes the bullet or the
 * heading off, or joins the paragraph to the one above; under a block drawn as
 * typed it goes to that block's end, since words joined to it would become part
 * of it, and under a code fence so would all that follows, and from such a
 * block's start, past the one empty line over it, to the end of what is above;
 * beside a bold word it deletes a letter, never half of the signs that make it
 * bold.
 */
export const deleteBackward: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (inTypedBlock(drawnTree(state), main.head) || (line.length > 0 && typedLine(state, line))) {
    if (main.head !== line.from || line.number < 3) return false;
    const gap = state.doc.line(line.number - 1);
    const above = state.doc.line(line.number - 2);
    if (gap.length > 0 || typedLine(state, gap) || above.length === 0) return false;
    dispatch(state.update({ selection: EditorSelection.cursor(above.to), scrollIntoView: true }));
    return true;
  }
  const { indent, sign } = openingOf(line);
  if (sign && main.head === line.from + indent.length + sign.length) {
    dispatch(clearOpening(state, line));
    return true;
  }
  if (main.head === line.from && line.number > 1) {
    const above = state.doc.line(line.number - 1);
    const spaced = line.length > 0 && above.length === 0 && above.number > 1;
    const target = spaced ? state.doc.line(above.number - 1) : above;
    if (typedLine(state, target) && (line.length > 0 || wordsUnder(state, target) !== null)) {
      dispatch(
        state.update({ selection: EditorSelection.cursor(target.to), scrollIntoView: true }),
      );
      return true;
    }
    if (spaced) {
      dispatch(
        state.update({
          // Of two empty lines one goes: the words stay apart from what is above.
          changes: { from: target.length > 0 ? target.to : above.from, to: line.from },
          scrollIntoView: true,
          userEvent: 'delete.backward',
        }),
      );
      return true;
    }
  }
  const at = beforeSigns(state, main.head);
  if (at === main.head || at <= line.from) return false;
  const start = line.from + findClusterBreak(line.text, at - line.from, false);
  dispatch(
    state.update({
      changes: emptiedBy(state, start, at),
      scrollIntoView: true,
      userEvent: 'delete.backward',
    }),
  );
  return true;
};

/** The words under a line, right there or past one empty line. */
function wordsUnder(state: EditorState, line: Line): Line | null {
  for (const number of [line.number + 1, line.number + 2]) {
    if (number > state.doc.lines) return null;
    const next = state.doc.line(number);
    if (next.length > 0) return next;
  }
  return null;
}

/** Whether `line` is the last of a block drawn as typed. */
function endsTypedBlock(state: EditorState, line: Line): boolean {
  if (line.length === 0 || !typedLine(state, line)) return false;
  return line.number === state.doc.lines || !typedLine(state, state.doc.line(line.number + 1));
}

/**
 * Delete over what is hidden: at a line's end it brings the next paragraph
 * up, without its bullet or heading, but never into a block drawn as typed, nor
 * a block into the words above it;
 * before a bold word it deletes a letter of it, never the signs alone.
 */
export const deleteForward: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (main.head === line.to && endsTypedBlock(state, line)) return wordsUnder(state, line) !== null;
  if (inTypedBlock(drawnTree(state), main.head)) return false;
  const remove = (from: number, to: number, gap: Change[] = []) => {
    dispatch(
      state.update({
        changes: [{ from, to }, ...gap],
        scrollIntoView: true,
        userEvent: 'delete.forward',
      }),
    );
    return true;
  };
  const { hidden } = state.field(formattedMarkdown);
  let at = main.head;
  for (const range of hidden) if (range.kind === 'inline' && range.from === at) at = range.to;
  if (line.length === 0 && line.number > 1 && line.number < state.doc.lines) {
    // The one empty line between a block and words, on either side.
    const above = state.doc.line(line.number - 1);
    const under = state.doc.line(line.number + 1);
    const both = above.length > 0 && under.length > 0;
    if (both && (typedLine(state, above) || typedLine(state, under))) return true;
  }
  if (at === line.to && line.length > 0 && line.number < state.doc.lines) {
    const next = wordsUnder(state, line) ?? state.doc.line(line.number + 1);
    // Answered, or the editor's own Delete would join them.
    if (typedLine(state, next)) return true;
    // Without what opens it: a quote in a quote has two signs.
    let words = next.from;
    for (const range of hidden) if (range.kind === 'line' && range.from === words) words = range.to;
    return remove(line.to, words, openingOf(next).sign === '' ? [] : gapUnder(state, next));
  }
  if (at === main.head) return false;
  const end = line.from + findClusterBreak(line.text, at - line.from, true);
  const emptied = emptiedBy(state, at, end);
  return remove(emptied.from, emptied.to);
};

/** Home with the caret already at a line's words: it stays, since the bullet before them is not text. */
export const stayAtWords: StateCommand = ({ state }) => {
  const { main } = state.selection;
  return (
    main.empty &&
    state
      .field(formattedMarkdown)
      .hidden.some((range) => range.kind === 'line' && range.to === main.head)
  );
};
