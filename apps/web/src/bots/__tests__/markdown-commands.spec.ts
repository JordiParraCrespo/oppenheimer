import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';
import {
  formattedMarkdown,
  formattedMarkdownView,
} from '../screens/bot-chat/bot-chat-pane/bot-file-editor/lib/formatted-markdown';
import {
  deleteBackward,
  deleteForward,
  newParagraph,
  setBlock,
  stayAtWords,
  toggleInline,
} from '../screens/bot-chat/bot-chat-pane/bot-file-editor/lib/markdown-commands';

/** A file as text: the last `|` is the caret, or `⟦` and `⟧` a selection. */
function open(marked: string): EditorState {
  const from = marked.indexOf('⟦');
  if (from !== -1) {
    const doc = marked.replace(/[⟦⟧]/g, '');
    return stateOf(doc, EditorSelection.single(from, marked.indexOf('⟧') - 1));
  }
  const at = marked.lastIndexOf('|');
  return stateOf(marked.slice(0, at) + marked.slice(at + 1), EditorSelection.single(at));
}

function stateOf(doc: string, selection = EditorSelection.single(0)): EditorState {
  return EditorState.create({
    doc,
    selection,
    extensions: [markdown({ base: markdownLanguage, addKeymap: false }), formattedMarkdownView],
  });
}

/**
 * `open`, but the editor's own first parse runs out of time after its first
 * piece, as on a busy machine: the library reads `Date.now` for its deadline,
 * then after each piece. The clock then stands still, so the file's own parse
 * to its end (`PARSE_MS`) never runs out here.
 */
function openParsedShort(marked: string): EditorState {
  const now = Date.now();
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValueOnce(now)
    .mockReturnValue(now + 1000);
  try {
    const state = open(marked);
    // Were the editor's parse not cut short, the case would prove nothing.
    expect(syntaxTree(state).length).toBeLessThan(state.doc.length);
    return state;
  } finally {
    clock.mockRestore();
  }
}

function run(marked: string, command: StateCommand, opened = open): string {
  let state = opened(marked);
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

function answer(marked: string, command: StateCommand) {
  const state = open(marked);
  let changed = false;
  const answered = command({
    state,
    dispatch: () => {
      changed = true;
    },
  });
  return { answered, changed };
}

/** The key does nothing at all, neither here nor by the editor's own command. */
const leftAlone = (marked: string, command: StateCommand): boolean => {
  const { answered, changed } = answer(marked, command);
  return answered && !changed;
};

/** The key is the editor's own to answer. */
const leftToTheEditor = (marked: string, command: StateCommand): boolean =>
  !answer(marked, command).answered;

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
      'x\n\n```\n# not a title\n- **a**\n```\n\n| a | b |\n|---|---|\n| *1* | 2 |\n\n<div>\n**x**\n</div>';
    expect(seen(doc)).toContain('<div>\n**x**\n</div>');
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
    const click = home.update({ selection: { anchor: 6 }, userEvent: 'select.pointer' });
    expect(click.state.selection.main.head).toBe(8);
    // There is no line above the first.
    expect(open('## |Title').update({ selection: { anchor: 0 } }).state.selection.main.head).toBe(
      3,
    );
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

  it('starts one line, not two, on a line that is still empty', () => {
    expect(run('one\n\n|', newParagraph)).toBe('one\n\n\n|');
  });

  // The regression: an empty line ends a table, so the next row was not part of it.
  it('is left to the editor in a table, at its end too', () => {
    const table = '| a | b |\n|---|---|\n| 1 | 2 |';
    expect(run(`${table}|`, newParagraph)).toBe(`${table}|`);
  });

  it('is the editor’s in a fence nobody closed, and a paragraph under one that is', () => {
    expect(run('```\na|', newParagraph)).toBe('```\na|');
    expect(run('```\na\n```|', newParagraph)).toBe('```\na\n```\n\n|');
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

  it('leaves a selection and a code block to the editor', () => {
    expect(run('⟦a **bold**⟧', deleteBackward)).toBe('⟦a **bold**⟧');
    expect(run('```\n- |a\n```', deleteBackward)).toBe('```\n- |a\n```');
  });

  it('joins two paragraphs in one press', () => {
    expect(run('one\n\n|two', deleteBackward)).toBe('one|two');
    expect(run('one\n\n\n|two', deleteBackward)).toBe('one\n\n|two');
    expect(run('\n|two', deleteBackward)).toBe('\n|two');
    expect(leftToTheEditor('one\n\ntw|o', deleteBackward)).toBe(true);
  });

  it('takes a bullet off where it stands, in from the margin too', () => {
    expect(run('- one\n  - |two', deleteBackward)).toBe('- one\n\n|two');
  });

  // The regression: half of `**` deleted leaves stars in the text and the word no longer bold.
  it('deletes a letter of a bold word, never half of its signs', () => {
    expect(run('a **bold**|', deleteBackward)).toBe('a **bol**|');
    expect(run('a **|bold**', deleteBackward)).toBe('a**|bold**');
    expect(run('a **b**|', deleteBackward)).toBe('a |');
    expect(run('a **👍🏽**|', deleteBackward)).toBe('a |');
  });
});

// What breaks this: a key that reads only the tree the editor had time to parse.
describe('past what the editor parsed when the file opened', () => {
  const code = 'x\n\n    code';
  it('knows a block of code', () => {
    expect(run(`${code}\n\n|two`, deleteBackward, openParsedShort)).toBe(`${code}|\n\ntwo`);
  });

  it('knows a bold word', () => {
    expect(run(`${code}\n\na **wo|rd** b`, toggleInline('bold'), openParsedShort)).toBe(
      `${code}\n\na wo|rd b`,
    );
  });
});

// What breaks this: words joined to a block, which makes them part of it, and under a fence all that follows too.
describe('beside a block drawn as typed', () => {
  const fence = '```\na\n```';
  const table = '| a |\n| - |\n| b |';
  const indented = 'x\n\n    code';
  it.each([fence, table, indented])('goes to its end on Backspace: %j', (block) => {
    expect(run(`${block}\n\n|two`, deleteBackward)).toBe(`${block}|\n\ntwo`);
  });

  it('does so with no empty line between', () => {
    expect(run(`${fence}\n|two`, deleteBackward)).toBe(`${fence}|\ntwo`);
    expect(run(`${fence}|\ntwo`, deleteForward)).toBe(`${fence}|\ntwo`);
  });

  it.each([fence, table, indented])('leaves the words under it on Delete: %j', (block) => {
    expect(leftAlone(`${block}|\n\ntwo`, deleteForward)).toBe(true);
  });

  it.each([fence, '  ```\n  a\n  ```', '    code'])(
    'is not brought up into the words above on Delete: %j',
    (block) => {
      expect(leftAlone(`one|\n\n${block}`, deleteForward)).toBe(true);
    },
  );

  it('keeps the one empty line between a block and the words beside it', () => {
    expect(run(`${table}\n|\ntwo`, deleteBackward)).toBe(`${table}|\n\ntwo`);
    expect(leftAlone(`${table}\n|\ntwo`, deleteForward)).toBe(true);
    expect(leftAlone('one\n|\n    code', deleteForward)).toBe(true);
    for (const above of ['one', table, '<div>\nx\n</div>'])
      expect(run(`${above}\n\n|    code`, deleteBackward)).toBe(`${above}|\n\n    code`);
    expect(run(`${table}\n\n\n|two`, deleteBackward)).toBe(`${table}\n\n|two`);
  });

  it('leaves the keys to the editor inside a block, and where nothing is beside it', () => {
    expect(leftToTheEditor('```\na\n``|`\n\ntwo', deleteForward)).toBe(true);
    expect(leftToTheEditor('```\na|\nb\n```', deleteForward)).toBe(true);
    expect(leftToTheEditor(`${fence}|`, deleteForward)).toBe(true);
    expect(leftToTheEditor(`${fence}\n\nt|wo`, deleteBackward)).toBe(true);
  });

  // What breaks this: a code block whose empty lines and first line Backspace no longer edits.
  it.each([
    'one\n\n```|\na\n```',
    'one\n\n    co|de',
    '```\na\n|\nb\n```',
    '```\na\n\n|b\n```',
    'one\n\n\n|    code',
    'one\n- a\n|  ```\n  c\n  ```',
    'one\n|```\na\n```',
    '|```\na\n```',
  ])('leaves Backspace in %j to the editor', (marked) => {
    expect(leftToTheEditor(marked, deleteBackward)).toBe(true);
  });

  it('answers Backspace itself where the caret goes over the empty line', () => {
    expect(answer('one\n\n|    code', deleteBackward).answered).toBe(true);
  });
});

describe('Delete over what is hidden', () => {
  it('brings the next paragraph up, without its bullet or heading', () => {
    expect(run('one|\n\ntwo', deleteForward)).toBe('one|two');
    expect(run('- one|\n- two', deleteForward)).toBe('- one|two');
    expect(run('one|\n\n## two', deleteForward)).toBe('one|two');
    expect(run('one|\n\n## T\ntext', deleteForward)).toBe('one|T\n\ntext');
    expect(run('one|\n\n1. a\n2. b', deleteForward)).toBe('one|a\n\n2. b');
    expect(run('one|\n\ntwo\nthree', deleteForward)).toBe('one|two\nthree');
    expect(run('one|\n', deleteForward)).toBe('one|');
  });

  it('deletes a letter of a bold word, never half of its signs', () => {
    expect(run('a |**bold**', deleteForward)).toBe('a |**old**');
    expect(run('a |**b**', deleteForward)).toBe('a |');
  });

  it('takes every kind of sign with the last letter', () => {
    expect(run('a |`b` c', deleteForward)).toBe('a | c');
    expect(run('a |~~b~~ c', deleteForward)).toBe('a | c');
    expect(run('a `b`| c', deleteBackward)).toBe('a | c');
    expect(run('a ~~b~~| c', deleteBackward)).toBe('a | c');
  });

  it('takes the signs of every style that ends with the letter', () => {
    for (const styled of ['***b***', '**`b`**', '~~**b**~~']) {
      expect(run(`a ${styled}| c`, deleteBackward)).toBe('a | c');
      expect(run(`a |${styled} c`, deleteForward)).toBe('a | c');
    }
    expect(run('a **c `b`**|', deleteBackward)).toBe('a **c **|');
    expect(run('a |**`b`c**', deleteForward)).toBe('a |**c**');
  });

  // What breaks this: a whole phrase gone for one press.
  it('keeps the words after a letter that another style follows', () => {
    expect(run('x |**a`b` c** d', deleteForward)).toBe('x |**`b` c** d');
    expect(run('x |**a*b* c** d', deleteForward)).toBe('x |***b* c** d');
    expect(run('x **c `b`a**| d', deleteBackward)).toBe('x **c `b`**| d');
  });

  it('brings the next line up past the signs that end this one, and without a quote’s own', () => {
    expect(run('a **word|**\n\nnext', deleteForward)).toBe('a **word|**next');
    expect(run('one|\n\n> two', deleteForward)).toBe('one|two');
    expect(run('> > a|\n> > b', deleteForward)).toBe('> > a|b');
  });

  it('leaves the plain letter, a selection and a code block to the editor', () => {
    expect(run('o|ne', deleteForward)).toBe('o|ne');
    expect(run('⟦a **b**⟧', deleteForward)).toBe('⟦a **b**⟧');
    expect(run('```\na|\nb\n```', deleteForward)).toBe('```\na|\nb\n```');
  });
});

describe('Home', () => {
  const stays = (marked: string) => stayAtWords({ state: open(marked), dispatch: () => {} });

  // The regression: Home at a bullet's words went to the line above.
  it('stays at the words of a bullet or a heading', () => {
    expect(stays('one\n- |two')).toBe(true);
    expect(stays('## |Title')).toBe(true);
    expect(stays('- tw|o')).toBe(false);
    expect(stays('|one')).toBe(false);
  });
});

describe('the text styles', () => {
  // What breaks this: words that look apart here and are the item above's to the bot.
  it('makes an item a paragraph of its own, whatever is around it', () => {
    expect(run('- one\n- t|wo\n- three', setBlock('text'))).toBe('- one\n\nt|wo\n- three');
    expect(run('- one\n- t|wo', setBlock('bullets'))).toBe('- one\n\nt|wo');
    expect(run('1. one\n2. t|wo\n3. three', setBlock('text'))).toBe('1. one\n\nt|wo\n\n3. three');
    expect(run('1. one\n2. |two\n3. three', deleteBackward)).toBe('1. one\n\n|two\n\n3. three');
    expect(run('⟦- one\n- two⟧\n\nend', setBlock('text'))).toBe('⟦one\n\ntwo⟧\n\nend');
    expect(run('1. one\n   more|\n2. two', setBlock('text'))).toBe('1. one\n   more|\n2. two');
    expect(run('1. |one\n   more\n2. two', deleteBackward)).toBe('|one\n   more\n\n2. two');
    expect(run('- one\n- |two\n- ', deleteBackward)).toBe('- one\n\n|two\n\n- ');
    expect(run('- one\n- |two\n---', deleteBackward)).toBe('- one\n\n|two\n\n---');
    expect(run('1. one\n2. |\n3. three', newParagraph)).toBe('1. one\n\n|\n3. three');
    expect(run('intro\n## T|wo\ntext', setBlock('text'))).toBe('intro\n\nT|wo\n\ntext');
  });

  // What breaks this: an empty line put inside the code of an item.
  it('leaves a block of code inside an item whole', () => {
    const code = '  ```\n  code\n  ```';
    expect(run(`- one\n- t|wo\n${code}`, setBlock('text'))).toBe(`- one\n\nt|wo\n\n${code}`);
  });

  it('parts the picked words from a plain line picked with them', () => {
    expect(run('⟦- a\n---⟧', setBlock('text'))).toBe('⟦a\n\n---⟧');
    expect(run('⟦## T\ntext⟧', setBlock('text'))).toBe('⟦T\n\ntext⟧');
  });

  it('keeps an item where it stands as its style changes, and what was under a heading out of it', () => {
    expect(run('1. one\n   1. t|wo', setBlock('bullets'))).toBe('1. one\n   - t|wo');
    expect(run('- one\n  - t|wo', setBlock('numbers'))).toBe('- one\n  1. t|wo');
    expect(run('## T|\ntext', setBlock('bullets'))).toBe('- T|\n\ntext');
    expect(run('- o|ne\n1. two', setBlock('numbers'))).toBe('1. o|ne\n1. two');
    expect(run('⟦## T\ntext⟧', setBlock('bullets'))).toBe('⟦- T\n- text⟧');
  });

  it('never writes a sign into the code of an item', () => {
    const code = '  ```\n  c\n  ```';
    expect(run(`⟦- one\n${code}\n- two⟧`, setBlock('h2'))).toBe(`⟦## one\n${code}\n## two⟧`);
  });

  it('takes the bullet off an empty item picked with others', () => {
    expect(run('⟦- a\n- \n- b⟧', setBlock('text'))).not.toContain('- ');
  });

  it('adds nothing where what is under starts something new, or is already apart', () => {
    expect(run('1. o|ne\n\n2. x', setBlock('text'))).toBe('o|ne\n\n2. x');
    expect(run('- a|\n## T', setBlock('text'))).toBe('a|\n## T');
  });

  it('parts the words from signs under them that would make them a heading', () => {
    expect(run('- one\n- t|wo\n===', setBlock('text'))).toBe('- one\n\nt|wo\n\n===');
  });

  it('keeps the caret at the end of the words of an item made plain', () => {
    expect(run('1. one\n2. two|\n3. three', setBlock('text'))).toBe('1. one\n\ntwo|\n\n3. three');
    expect(run('1. one\n⟦2. two\n3. three⟧\n4. four', setBlock('numbers'))).toBe(
      '1. one\n⟦\ntwo\n\nthree⟧\n\n4. four',
    );
  });

  it('adds no empty line where there is one, nor to words already plain', () => {
    expect(run('- one\n\n- t|wo', setBlock('text'))).toBe('- one\n\nt|wo');
    expect(run('- one\n\n- |two', deleteBackward)).toBe('- one\n\n|two');
    expect(run('one\nt|wo', setBlock('text'))).toBe('one\nt|wo');
    expect(run('⟦one\ntwo⟧', setBlock('text'))).toBe('⟦one\ntwo⟧');
  });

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

  // What breaks this: bold pressed again to go on in plain text, which threw at the end of a file.
  it('ends a style at the end of its words, on either side of its signs', () => {
    expect(run('one **two**|', toggleInline('bold'))).toBe('one **two**|');
    expect(run('one **two|**', toggleInline('bold'))).toBe('one **two**|');
    expect(run('one *two|*\n\nnext', toggleInline('italic'))).toBe('one *two*|\n\nnext');
    expect(run('one ***two***|', toggleInline('bold'))).toBe('one ***two***|');
    expect(run('one ***two***|', toggleInline('italic'))).toBe('one ***two***|');
    expect(run('one **two**| and more', toggleInline('bold'))).toBe('one **two**| and more');
  });

  // What breaks this: bold that never ends, and its signs doubled in the file.
  it('ends a style after a space too, which goes past its signs', () => {
    expect(run('see **two |**', toggleInline('bold'))).toBe('see **two** |');
    expect(run('*two words  |* on', toggleInline('italic'))).toBe('*two words*  | on');
    expect(run('a **b** c |', toggleInline('bold'))).toBe('a **b** c **|**');
    expect(run('```\n**|**\n```', toggleInline('bold'))).toBe('```\n**|**\n```');
    expect(run('a **I |**', toggleInline('bold'))).toBe('a **I** |');
    expect(run('a **b\t|**', toggleInline('bold'))).toBe('a **b**\t|');
    expect(run('a **b *c* d |**', toggleInline('bold'))).toBe('a **b *c* d** |');
    expect(run('a **b *c |***', toggleInline('italic'))).toBe('a **b *c* |**');
    expect(run('a **use `*` |**', toggleInline('bold'))).toBe('a **use `*`** |');
  });

  it('does not take a sign that opens, or stands alone, for the end of a style', () => {
    expect(run('**Name**: a |**b** c', toggleInline('bold'))).toBe('**Name**: a |b c');
    expect(run('a **b |', toggleInline('bold'))).toBe('a **b **|**');
    expect(run('a **b | cd', toggleInline('bold'))).toBe('a **b **|** cd');
  });

  it('ends bold alone on words that are italic too, and italic with it', () => {
    expect(run('a ***b|***', toggleInline('bold'))).toBe('a ***b**|*');
    expect(run('a ***b**|*', toggleInline('italic'))).toBe('a ***b***|');
    expect(run('a ***b|***', toggleInline('italic'))).toBe('a ***b***|');
    expect(run('a ***b |***', toggleInline('bold'))).toBe('a ***b** |*');
    expect(run('a ***|***', toggleInline('bold'))).toBe('a *|*');
    expect(run('a ***|***', toggleInline('italic'))).toBe('a **|**');
  });

  // What breaks this: stars written into a command that the bot then reads as part of it.
  it('goes round inline code, never into it', () => {
    expect(run('run `ec|ho hello` now', toggleInline('bold'))).toBe('run **`ec|ho hello`** now');
    expect(run('run **`ec|ho hello`** now', toggleInline('bold'))).toBe('run `ec|ho hello` now');
    expect(run('run `echo ⟦hello` now⟧', toggleInline('italic'))).toBe('run *⟦`echo hello` now⟧*');
    expect(run('⟦run `echo⟧ hello`', toggleInline('bold'))).toBe('**⟦run `echo hello`⟧**');
    expect(run('⟦`a\nb`⟧', toggleInline('bold'))).toBe('**⟦`a\nb`⟧**');
    expect(run('a `*|*` b', toggleInline('italic'))).toBe('a *`*|*`* b');
  });

  it('styles a whole word from its end, or where a part of it alone has the style', () => {
    expect(run('one two|', toggleInline('bold'))).toBe('one **two|**');
    expect(run('one |two', toggleInline('bold'))).toBe('one **|two**');
    expect(run('a **b**|c', toggleInline('bold'))).toBe('a **b|c**');
    expect(run('one **|two**', toggleInline('bold'))).toBe('one |two');
    expect(run('one **⟦two⟧**', toggleInline('bold'))).toBe('one ⟦two⟧');
    expect(run('⟦one **two**⟧', toggleInline('bold'))).toBe('**⟦one two⟧**');
  });

  // What breaks this: a bold title that stops being bold on Enter, its stars on the line below.
  it('ends bold and italic on Enter at the end of their words', () => {
    expect(run('**Title|**', newParagraph)).toBe('**Title**\n\n|');
    expect(run('**Title |**', newParagraph)).toBe('**Title** \n\n|');
    expect(run('- ***Title|***', newParagraph)).toBe('- ***Title***\n- |');
    expect(run('**Ti|tle**', newParagraph)).toBe('**Ti\n\n|tle**');
    expect(run('a **⟦b⟧** c', newParagraph)).not.toContain('b');
  });

  // What breaks this: room made above a bold title, which left its stars on the line above it.
  it('takes the whole style down on Enter at the start of its words', () => {
    expect(run('one\n\n**|Title** x', newParagraph)).toBe('one\n\n\n\n|**Title** x');
    expect(run('***|Title***', newParagraph)).toBe('\n\n|***Title***');
    expect(run('see **|two** on', newParagraph)).toBe('see \n\n|**two** on');
    expect(run('- **|Name**: a', newParagraph)).toBe(run('- |**Name**: a', newParagraph));
    expect(run('a **b**|*c*', newParagraph)).toBe('a **b**\n\n|*c*');
    expect(run('**a**| b', newParagraph)).toBe('**a**\n\n| b');
  });

  // What breaks this: Bold, then Enter with nothing typed, which left stars on two lines.
  it('takes a style with no words yet off on Enter', () => {
    expect(run('one\n\n**|**', newParagraph)).toBe(run('one\n\n|', newParagraph));
    expect(run('a ***|***', newParagraph)).toBe('a \n\n|');
    expect(run('- a\n- *|*', newParagraph)).toBe(run('- a\n- |', newParagraph));
  });

  // What breaks this: Ctrl+I handed on, where the editor's own key picks the words to type over.
  it('answers the key itself where it ends a style', () => {
    expect(answer('one *two|*', toggleInline('italic')).answered).toBe(true);
    expect(answer('a *|*', toggleInline('italic')).answered).toBe(true);
    expect(run('a ***b**|*', toggleInline('bold'))).toBe('a ***b**|*');
    expect(run('x ***b|***y', toggleInline('bold'))).toBe('x *b|*y');
  });

  it('takes a style off from the start of its words, and one with no words yet', () => {
    expect(run('one |**two** and', toggleInline('bold'))).toBe('one |two and');
    expect(run('a **|**', toggleInline('bold'))).toBe('a |');
    expect(run('a *|*', toggleInline('italic'))).toBe('a |');
    expect(run('a **|**', toggleInline('italic'))).toBe('a ***|***');
  });

  it('keeps the signs off the spaces round a selection, where they would show', () => {
    expect(run('a⟦ word ⟧b', toggleInline('italic'))).toBe('a *⟦word⟧* b');
  });

  // The regression: `**- item**` is no longer a list item.
  it('styles the words of a list item, never its bullet', () => {
    expect(run('- one\n⟦- two⟧', toggleInline('bold'))).toBe('- one\n- **⟦two⟧**');
    expect(run('⟦- one\n\n# two⟧', toggleInline('italic'))).toBe('- *⟦one*\n\n# *two⟧*');
  });

  // What breaks this: the words after the code on its second line, left out of the style.
  it('styles code written over two lines, and the words after it, as one stretch', () => {
    expect(run('⟦a `b\nc` d⟧', toggleInline('bold'))).toBe('**⟦a `b\nc` d⟧**');
  });

  it('makes one bold stretch of words that were partly bold', () => {
    expect(run('⟦a **b** c⟧', toggleInline('bold'))).toBe('**⟦a b c⟧**');
    expect(run('⟦a **b⟧ c**', toggleInline('bold'))).toBe('**⟦a b⟧ c**');
  });

  it('starts a bold stretch where there is no word yet', () => {
    expect(run('a |', toggleInline('bold'))).toBe('a **|**');
  });

  it('starts a style on an empty line', () => {
    expect(run('one\n\n|', setBlock('bullets'))).toBe('one\n\n- |');
  });

  it('leaves a code block alone', () => {
    expect(run('```\na|\n```', toggleInline('bold'))).toBe('```\na|\n```');
    expect(run('```\na|\n```', setBlock('h1'))).toBe('```\na|\n```');
  });
});
