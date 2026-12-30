import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  formattedMarkdown,
  formattedMarkdownView,
} from '../screens/bot-chat/bot-chat-pane/bot-file-editor/lib/formatted-markdown';
import {
  deleteBackward,
  newParagraph,
  setBlock,
  toggleInline,
} from '../screens/bot-chat/bot-chat-pane/bot-file-editor/lib/markdown-commands';

/** A file as text: `|` is the caret, `[` and `]` a selection. */
function open(marked: string): EditorState {
  const at = marked.indexOf('|');
  const from = marked.indexOf('⟦');
  return stateOf(marked.replace(/[|⟦⟧]/g, ''), selectionIn(marked, at, from));
}

function selectionIn(marked: string, at: number, from: number) {
  return from === -1
    ? EditorSelection.single(at === -1 ? 0 : at)
    : EditorSelection.single(from, marked.indexOf('⟧') - 1);
}

function stateOf(doc: string, selection = EditorSelection.single(0)): EditorState {
  return EditorState.create({
    doc,
    selection,
    extensions: [markdown({ base: markdownLanguage, addKeymap: false }), formattedMarkdownView],
  });
}

function run(marked: string, command: StateCommand): string {
  let state = open(marked);
  command({
    state,
    dispatch: (transaction) => {
      state = transaction.state;
    },
  });
  const text = state.sliceDoc();
  const { main } = state.selection;
  if (main.empty) return `${text.slice(0, main.head)}|${text.slice(main.head)}`;
  return `${text.slice(0, main.from)}⟦${text.slice(main.from, main.to)}⟧${text.slice(main.to)}`;
}

/** What a person sees of the file: its text without what is hidden. */
function seen(doc: string): string {
  const state = stateOf(doc);
  let text = '';
  let at = 0;
  for (const { from, to } of state.field(formattedMarkdown).hidden) {
    text += state.sliceDoc(at, from);
    at = to;
  }
  return text + state.sliceDoc(at);
}

describe('a file drawn as formatted text', () => {
  it('hides the signs that only say how the words look', () => {
    expect(seen('x\n\n## How you speak\n\n- **No** praise, *no* `filler`')).toBe(
      'x\n\nHow you speak\n\nNo praise, no filler',
    );
  });

  // The regression: a sign hidden in a code block would be missing from what the bot reads back.
  it('shows a code block, a table and HTML as typed', () => {
    const doc =
      'x\n\n```\n# not a title\n- **a**\n```\n\n| a | b |\n|---|---|\n| *1* | 2 |\n\n<b>**x**</b>';
    expect(seen(doc)).toContain('```\n# not a title\n- **a**\n```');
    expect(seen(doc)).toContain('| *1* | 2 |');
  });

  it('shows a link by its words, and its address once the caret is in it', () => {
    expect(seen('x [the plan](https://a.b/c)')).toBe('x the plan');
    const inside = open('x [the pl|an](https://a.b/c)').field(formattedMarkdown);
    expect(inside.hidden).toEqual([]);
  });

  it('puts the caret at the words of a line, never before its bullet', () => {
    const state = open('- one\n- two|');
    const home = state.update({ selection: { anchor: 6 } }).state;
    expect(home.selection.main.head).toBe(8);
    expect(home.update({ selection: { anchor: 6 } }).state.selection.main.head).toBe(5);
  });
});

describe('Enter', () => {
  it('starts a paragraph with an empty line between the two in the file', () => {
    expect(run('one|', newParagraph)).toBe('one\n\n|');
  });

  it('goes on with a list, and leaves it on an empty item', () => {
    expect(run('- one|', newParagraph)).toBe('- one\n- |');
    expect(run('1. one|', newParagraph)).toBe('1. one\n2. |');
    // Without the empty line, what is typed next would still be the item above.
    expect(run('- one\n- |', newParagraph)).toBe('- one\n\n|');
  });

  it('is left to the editor in a code block', () => {
    expect(run('```\na|\n```', newParagraph)).toBe('```\na|\n```');
  });
});

describe('Backspace over what is hidden', () => {
  it('takes a heading or a bullet off at the start of its words', () => {
    expect(run('## |Title', deleteBackward)).toBe('|Title');
    expect(run('- one\n- |two', deleteBackward)).toBe('- one\n\n|two');
  });

  it('joins two paragraphs in one press', () => {
    expect(run('one\n\n|two', deleteBackward)).toBe('one|two');
  });

  // The regression: half of `**` deleted leaves stars in the text and the word no longer bold.
  it('deletes a letter of a bold word, never half of its signs', () => {
    expect(run('a **bold**|', deleteBackward)).toBe('a **bol**|');
    expect(run('a **|bold**', deleteBackward)).toBe('a**|bold**');
    expect(run('a **b**|', deleteBackward)).toBe('a |');
    expect(run('a **👍🏽**|', deleteBackward)).toBe('a |');
  });
});

describe('the text styles', () => {
  it('makes a line a heading, another heading, and plain again', () => {
    expect(run('ti|tle', setBlock('h2'))).toBe('## ti|tle');
    expect(run('## ti|tle', setBlock('h1'))).toBe('# ti|tle');
    expect(run('## ti|tle', setBlock('h2'))).toBe('ti|tle');
  });

  it('numbers every picked line and leaves the empty ones between', () => {
    expect(run('⟦one\n\ntwo⟧', setBlock('numbers'))).toBe('1. ⟦one\n\n2. two⟧');
  });

  it('makes the word under the caret bold, and takes it off again', () => {
    expect(run('a wo|rd b', toggleInline('bold'))).toBe('a **wo|rd** b');
    expect(run('a **wo|rd** b', toggleInline('bold'))).toBe('a wo|rd b');
  });

  it('keeps the signs off the spaces round a selection, where they would show', () => {
    expect(run('a⟦ word ⟧b', toggleInline('italic'))).toBe('a *⟦word⟧* b');
  });

  // The regression: `**- item**` is no longer a list item.
  it('styles the words of a list item, never its bullet', () => {
    expect(run('- one\n⟦- two⟧', toggleInline('bold'))).toBe('- one\n- **⟦two⟧**');
    expect(run('⟦- one\n\n# two⟧', toggleInline('italic'))).toBe('- *⟦one*\n\n# *two⟧*');
  });

  it('makes one bold stretch of words that were partly bold', () => {
    expect(run('⟦a **b** c⟧', toggleInline('bold'))).toBe('**⟦a b c⟧**');
    expect(run('⟦a **b⟧ c**', toggleInline('bold'))).toBe('**⟦a b⟧ c**');
  });

  it('starts a bold stretch where there is no word yet', () => {
    expect(run('a |', toggleInline('bold'))).toBe('a **|**');
  });

  it('leaves a code block alone', () => {
    expect(run('```\na|\n```', setBlock('h1'))).toBe('```\na|\n```');
  });
});
