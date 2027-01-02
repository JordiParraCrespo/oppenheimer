import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parsePromptFile,
  promptDirsIn,
  readPrompts,
  renderPromptModule,
} from '../../scripts/prompt-files.mjs';

/**
 * What a model is told is Markdown in a module's `domain/prompts/`, read by
 * the API from the `prompts.gen.ts` generated beside it. This spec holds
 * what keeps that true: the committed module is what the Markdown generates,
 * no prompt outgrows the ceiling or goes unread, and a prompt file is read
 * the way `prompt-files.mjs` says (a note never sent, a broken file refused). `bot-prompt-text.policy.spec.ts`
 * covers how the words reach the code; `bot-prompt.policy.spec.ts` which are
 * sent to which bot.
 */
const promptDirs = promptDirsIn(join(__dirname, '..'));

/** The text of every source file of a module, its specs and its generated prompts aside. */
function moduleSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'prompts' ? [] : moduleSources(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [readFileSync(path, 'utf8')]
      : [];
  });
}

/**
 * Every run of a prompt id's characters (kebab-case, `/` after a folder, `.`
 * before a fragment) written between single quotes, gathered in one pass. A
 * search of the module for each id instead is prompts × module size: past
 * 1,500 prompts over 3 MB, it took longer than the test's timeout under CI's
 * load. The lookahead leaves the closing quote unread, so it can open the
 * next literal, as a search for `'id'` would find it.
 */
function quotedIds(source: string): Set<string> {
  return new Set(Array.from(source.matchAll(/'(?=([a-z0-9./-]+)')/g), (match) => match[1]));
}

/** The longest a single prompt may be, in characters: about 2,000 tokens. */
const PROMPT_CEILING = 8_000;

describe('prompt files', () => {
  it('finds the modules that keep prompts', () => {
    expect(promptDirs.length).toBeGreaterThan(0);
  });

  // The words of a module that moved inside another would be generated no more, and read as before.
  it('finds the prompts of a module inside another', () => {
    const src = mkdtempSync(join(tmpdir(), 'prompt-dirs-'));
    const prompts = (module: string) => join(src, module, 'domain', 'prompts');
    const modules = ['bots', 'bots/modules/places'];
    for (const dir of [...modules.map(prompts), join(src, 'hosts', 'domain')]) {
      mkdirSync(dir, { recursive: true });
    }

    const found = promptDirsIn(src);
    rmSync(src, { recursive: true });

    expect(found).toEqual(modules.map(prompts));
  });

  // The words are edited in Markdown and read from the module generated from
  // them. A file edited without `generate:prompts` would leave every model on
  // the old words while the diff shows the new ones.
  it.each(promptDirs)('%s: the committed module is what its Markdown generates', (dir) => {
    const committed = readFileSync(join(dir, 'prompts.gen.ts'), 'utf8');
    expect(committed).toBe(renderPromptModule(readPrompts(dir)));
  });

  // Every prompt is paid for on each call it is sent in. A ceiling makes a
  // prompt that outgrows it a decision someone takes in a diff: split it, or
  // raise the number here and say why.
  it.each(promptDirs)('%s: no prompt is longer than the ceiling', (dir) => {
    const over = readPrompts(dir)
      .filter((prompt) => prompt.text.length > PROMPT_CEILING)
      .map((prompt) => `${prompt.id} (${prompt.text.length})`);
    expect(over).toEqual([]);
  });

  // A prompt nothing reads is words someone will edit believing a model
  // hears them. An id is always written out where it is read (the types ask
  // for the literal), so a prompt no source file names is one nothing sends.
  // An id built at run time (a template cast to a prompt's id) would read as
  // unread here: write the ids out, in a table when a value chooses one.
  it.each(promptDirs)('%s: every prompt is read somewhere in its module', (dir) => {
    const quoted = quotedIds(moduleSources(join(dir, '..', '..')).join('\n'));
    const unread = readPrompts(dir)
      .map((prompt) => prompt.id)
      .filter((id) => !quoted.has(id));
    expect(unread).toEqual([]);
  });

  it('reads a file with no marker as one prompt, named for the file', () => {
    expect(parsePromptFile('rules.md', '\n# Rules\n\n- Never guess.\n')).toEqual([
      { id: 'rules', text: '# Rules\n\n- Never guess.', slots: [] },
    ]);
  });

  it('reads each fragment as a prompt of its own, with its slots', () => {
    const source = [
      '<!-- fragment: opening -->',
      '',
      'You are {{name}}, and {{name}} only.',
      '',
      '<!-- fragment: closing -->',
      'Ask {{owner}}.',
      '',
    ].join('\n');
    expect(parsePromptFile('identity.md', source)).toEqual([
      { id: 'identity.opening', text: 'You are {{name}}, and {{name}} only.', slots: ['name'] },
      { id: 'identity.closing', text: 'Ask {{owner}}.', slots: ['owner'] },
    ]);
  });

  // A folder says where its words are sent, so two files of one name (a
  // section of the system prompt, the note that opens a turn) stay apart.
  it('puts the folder a file sits in at the front of its ids', () => {
    expect(parsePromptFile('rules.md', 'Never guess.', 'system')).toEqual([
      { id: 'system/rules', text: 'Never guess.', slots: [] },
    ]);
    expect(
      parsePromptFile('context.md', '<!-- fragment: now -->\nIt is {{now}}.', 'turn')[0]?.id,
    ).toBe('turn/context.now');
    expect(() => parsePromptFile('rules.md', 'Never guess.', 'System Prompt')).toThrow(
      /kebab-case/,
    );
  });

  // A note says why the words are what they are. One that reached the model
  // would be an instruction nobody meant to give.
  it('never sends a note: it is dropped from above the words, and refused among them', () => {
    const noted = '<!-- Added after a bot guessed a host. -->\n\nNever guess a host.\n';
    expect(parsePromptFile('rules.md', noted)[0]?.text).toBe('Never guess a host.');
    const fragment = '<!-- fragment: hosts -->\n<!-- Why. -->\n\nNever guess a host.\n';
    expect(parsePromptFile('rules.md', fragment)[0]?.text).toBe('Never guess a host.');
    expect(() => parsePromptFile('rules.md', 'Never guess.\n<!-- why -->\nAsk.\n')).toThrow(
      /above the words/,
    );
  });

  it('refuses what would be sent broken or not at all', () => {
    expect(() => parsePromptFile('rules.md', 'Before.\n<!-- fragment: a -->\nWords.')).toThrow(
      /belong to no fragment/,
    );
    expect(() => parsePromptFile('rules.md', '<!-- fragment: a -->\n\n')).toThrow(/empty/);
    expect(() => parsePromptFile('rules.md', 'Hello {{ name }}.')).toThrow(/slot/);
    expect(() => parsePromptFile('Rules.md', 'Words.')).toThrow(/kebab-case/);
    expect(() => parsePromptFile('rules.md', '<!-- fragment: Not Kebab -->\nWords.')).toThrow(
      /kebab-case/,
    );
  });

  // A skill is the SKILL.md other agents read (Agent Skills): a name that
  // must match its file, so `use_skill` finds it by that name, and a
  // description the bot picks it by. What breaks this: a skill whose
  // frontmatter is sent as words, or one listed under another name.
  it('reads a skill file as its description and its body, in the Agent Skills format', () => {
    const source =
      '<!-- why it is a skill -->\n\n---\nname: watch-inbox\ndescription: Offer to watch the inbox.\n---\n\n1. Check.\n';
    expect(parsePromptFile('skill-watch-inbox.md', source, 'mail')).toEqual([
      { id: 'mail/skill-watch-inbox.description', text: 'Offer to watch the inbox.', slots: [] },
      { id: 'mail/skill-watch-inbox.body', text: '1. Check.', slots: [] },
    ]);
    const named = (name: string) => `---\nname: ${name}\ndescription: D.\n---\nBody.`;
    expect(() => parsePromptFile('skill-watch-inbox.md', named('inbox'))).toThrow(
      /not "watch-inbox"/,
    );
    expect(() => parsePromptFile('skill-a.md', 'Body.')).toThrow(/frontmatter/);
    expect(() =>
      parsePromptFile('skill-a.md', `---\nname: a\ndescription: ${'x'.repeat(1025)}\n---\nBody.`),
    ).toThrow(/1,024/);
    expect(() => parsePromptFile('skill-a.md', '---\nname: a\ndescription: D.\n---\n')).toThrow(
      /body/,
    );
  });

  it('types a prompt by its slots, so an unfilled one does not compile', () => {
    const module = renderPromptModule([
      { id: 'rules', text: 'Never guess.', slots: [] },
      { id: 'identity.opening', text: 'You are {{name}}.', slots: ['name'] },
    ]);
    expect(module).toContain('  | "rules"\n  | "identity.opening";');
    expect(module).toContain('  "identity.opening": { name: string };');
    expect(module).not.toContain('"rules": {');
  });
});
