import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type Extension,
  type Range,
  StateField,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { DOCUMENT_HEADING, DOCUMENT_TITLE } from './document-headings';

/** How far one level of a list stands in, and so the width of its bullet or number. */
const INDENT_PX = 22;
/** How long one keystroke may wait for the whole file to be parsed; the largest takes a few. */
const PARSE_MS = 60;

/**
 * Room is set with `!`: the editor's own stylesheet pads every line, and the
 * console's classes lose to it without.
 */
const HEADING_LINES: Record<string, string> = {
  ATXHeading1: DOCUMENT_TITLE,
  ATXHeading2: `pt-4! ${DOCUMENT_HEADING}`,
  ATXHeading3: 'pt-2! text-body font-semibold',
  ATXHeading4: 'pt-2! text-body font-semibold',
  ATXHeading5: 'pt-2! text-body font-semibold',
  ATXHeading6: 'pt-2! text-body font-semibold',
};
const LARGE_HEADING = /^# /;
const HEADING = /^#{1,6} /;

const INLINE_STYLES: Record<string, string> = {
  StrongEmphasis: 'font-semibold',
  Emphasis: 'italic',
  Strikethrough: 'line-through',
  InlineCode: 'rounded-xs bg-hover-surface px-1 py-px font-mono text-[0.875em]',
  Link: 'text-link',
};

/** The signs inside a line that only say how its words look. */
const INLINE_MARKS = new Set(['EmphasisMark', 'CodeMark', 'StrikethroughMark']);

class ListMarker extends WidgetType {
  constructor(private readonly sign: string) {
    super();
  }

  override eq(other: ListMarker) {
    return other.sign === this.sign;
  }

  override toDOM() {
    const marker = document.createElement('span');
    marker.className = 'inline-block text-fg-muted select-none';
    marker.style.width = `${INDENT_PX}px`;
    marker.style.textIndent = '0';
    marker.textContent = this.sign;
    return marker;
  }
}

/** A stretch of the file that is there but not drawn as typed. */
export interface HiddenRange {
  from: number;
  to: number;
  /** `line`: what opens a line (`## `, `- `). `inline`: a sign round some words (`**`). */
  kind: 'line' | 'inline';
}

export interface FormattedMarkdown {
  decorations: DecorationSet;
  atomic: DecorationSet;
  hidden: readonly HiddenRange[];
  /**
   * The tree it was drawn from, parsed to the file's end where `PARSE_MS`
   * allows, once for each state. The editor's own parse stops after 20ms or
   * 3000 characters, so `syntaxTree` alone can end before the block a key is
   * beside, and the key then takes the block for words.
   */
  tree: Tree;
}

function listDepth(item: SyntaxNode): number {
  let depth = 0;
  for (let node: SyntaxNode | null = item; node; node = node.parent)
    if (node.name === 'ListItem') depth += 1;
  return depth;
}

function roomUnder(above: string): string {
  if (LARGE_HEADING.test(above)) return 'text-[10px] leading-3.5';
  return HEADING.test(above) ? 'text-[8px] leading-2' : 'text-[10px] leading-3';
}

/** Where the words start after a sign that ends at `at`: past the spaces, on the same line. */
function wordsAfter(state: EditorState, at: number, most = Number.POSITIVE_INFINITY): number {
  const line = state.doc.lineAt(at);
  const spaces = /^[ \t]*/.exec(line.text.slice(at - line.from))?.[0].length ?? 0;
  return at + Math.min(spaces, most);
}

/**
 * The file as formatted text: headings at their size, bullets and numbers,
 * bold as bold, with the signs that say so hidden. The text under it stays
 * the file's own, letter for letter, so what a person did not touch is saved
 * as it was. What it has no shape for (a table, HTML, a code fence) shows as
 * typed.
 */
function formatMarkdown(state: EditorState): FormattedMarkdown {
  const drawn: Range<Decoration>[] = [];
  const hidden: HiddenRange[] = [];
  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? syntaxTree(state);
  const caret = state.selection.main;

  const hide = (from: number, to: number, kind: HiddenRange['kind'], widget?: WidgetType) => {
    if (to <= from) return;
    hidden.push({ from, to, kind });
    drawn.push(Decoration.replace(widget ? { widget } : {}).range(from, to));
  };
  const styleLines = (from: number, to: number, className: string) => {
    for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
      drawn.push(Decoration.line({ class: className }).range(line.from));
      if (line.to >= to || line.number === state.doc.lines) return;
    }
  };

  tree.iterate({
    enter: (ref) => {
      const { name, from, to } = ref;
      if (name in HEADING_LINES) {
        styleLines(from, from, HEADING_LINES[name] as string);
        return;
      }
      if (name === 'FencedCode' || name === 'CodeBlock') {
        styleLines(from, to, 'bg-hover-surface px-3! font-mono text-[0.875em]');
        return false;
      }
      if (name === 'HTMLBlock' || name === 'Table') {
        styleLines(from, to, 'font-mono text-[0.875em]');
        return false;
      }
      if (name === 'Blockquote') {
        styleLines(from, to, 'border-border border-l-2 pl-3! text-fg-muted');
        return;
      }
      if (name === 'HorizontalRule') {
        styleLines(from, from, 'text-fg-subtle');
        return;
      }
      if (name === 'HeaderMark' && from === state.doc.lineAt(from).from) {
        const setext = ref.node.parent?.name.startsWith('Setext');
        if (!setext) hide(from, wordsAfter(state, to), 'line');
        return;
      }
      if (name === 'QuoteMark') {
        hide(from, wordsAfter(state, to, 1), 'line');
        return;
      }
      if (name === 'ListMark') {
        const line = state.doc.lineAt(from);
        const item = ref.node.parent;
        if (!item || state.doc.sliceString(line.from, from).trim() !== '') return;
        const depth = listDepth(item);
        const numbered = item.parent?.name === 'OrderedList';
        drawn.push(
          Decoration.line({
            class: 'py-[2.5px]!',
            attributes: {
              style: `padding-left:${INDENT_PX * depth}px;text-indent:-${INDENT_PX}px`,
            },
          }).range(line.from),
        );
        const sign = numbered ? state.doc.sliceString(from, to) : '•';
        hide(line.from, wordsAfter(state, to, 1), 'line', new ListMarker(sign));
        return;
      }
      if (name in INLINE_STYLES) {
        // A link under the caret shows its address, the only place to change it.
        const typed = name === 'Link' && caret.from <= to && caret.to >= from;
        drawn.push(Decoration.mark({ class: INLINE_STYLES[name] as string }).range(from, to));
        const [, close] = ref.node.getChildren('LinkMark');
        if (name === 'Link' && close && ref.node.getChild('URL') && !typed) {
          hide(from, from + 1, 'inline');
          hide(close.from, to, 'inline');
        }
        return;
      }
      if (INLINE_MARKS.has(name)) hide(from, to, 'inline');
      return;
    },
  });

  // The empty line under a paragraph is the room between it and the next, not a
  // line of its own. One more, or the last, is where somebody is about to write.
  for (let number = 2; number < state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const above = state.doc.line(number - 1).text;
    if (line.length > 0 || above === '' || inTypedBlock(tree, line.from)) continue;
    drawn.push(Decoration.line({ class: roomUnder(above) }).range(line.from));
  }

  const decorations = Decoration.set(drawn, true);
  return {
    decorations,
    atomic: decorations.update({ filter: (_from, _to, value) => value.point && !value.spec.class }),
    hidden: hidden.sort((a, b) => a.from - b.from),
    tree,
  };
}

/** The blocks drawn as typed, where a sign is only a letter. */
const TYPED_BLOCKS = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'Table']);

function typedBlockAt(tree: Tree, at: number, side: -1 | 1): SyntaxNode | null {
  let node: SyntaxNode | null = tree.resolveInner(at, side);
  while (node && !TYPED_BLOCKS.has(node.name)) node = node.parent;
  return node;
}

/** Whether `at` is in a block that is drawn as typed; its end is in it too, but for a fence that is closed. */
export function inTypedBlock(tree: Tree, at: number): boolean {
  if (typedBlockAt(tree, at, 1)) return true;
  const ending = typedBlockAt(tree, at, -1);
  if (!ending) return false;
  const [, closing] = ending.getChildren('CodeMark');
  return closing === undefined || closing.to !== at;
}

export const formattedMarkdown = StateField.define<FormattedMarkdown>({
  create: formatMarkdown,
  update: (value, transaction) =>
    transaction.docChanged ||
    transaction.selection ||
    syntaxTree(transaction.state) !== syntaxTree(transaction.startState)
      ? formatMarkdown(transaction.state)
      : value,
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).atomic),
  ],
});

/**
 * Keeps the caret off the wrong side of a bullet or a heading's signs, where
 * what is typed would break them: it stands at the words, and one more step
 * back goes to the end of the line above.
 */
const caretAtWords = EditorState.transactionFilter.of((transaction) => {
  const next = transaction.selection?.main;
  if (!next?.empty || transaction.docChanged) return transaction;
  const { hidden } = transaction.startState.field(formattedMarkdown);
  const opening = hidden.find((range) => range.kind === 'line' && range.from === next.head);
  if (!opening) return transaction;
  const steppedBack =
    transaction.startState.selection.main.head === opening.to &&
    !transaction.isUserEvent('select.pointer');
  const head = steppedBack && opening.from > 0 ? opening.from - 1 : opening.to;
  return [transaction, { selection: EditorSelection.cursor(head), sequential: true }];
});

export const formattedMarkdownView: Extension = [formattedMarkdown, caretAtWords];
