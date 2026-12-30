#!/usr/bin/env node
// PreToolUse hook on Write, Edit and MultiEdit: before an agent changes a
// file, it has opened the documents that rule it. The rule files load by
// themselves only for some reads, never before a new file is written and never
// for a checkout that is not the session's; the longer documents never do. So
// the first edit that needs one is refused, with the documents to read whole,
// and the agent repeats it.
//
// What is asked for. A file of the API is in the `paths` of about ten rule files,
// which is right for a tool that loads them and too much to ask for. The tables
// below keep, for each document, the kind of file it decides something about:
//
// - a larger edit or a new file: the guide of its area, then the rules of its
//   kind of file, the narrowest first, three documents at most;
// - an edit of up to three lines: the first of those rules and no guide. It
//   places nothing, and a guide is about where a piece goes;
// - a spec: the rules on tests, whatever it tests;
// - nothing for generated files, a line of copy, Markdown, other JSON, lockfiles.
//
// The three are chosen before what was read is taken out, so reading them does
// not bring up three more: a kind of file always asks for the same ones.
//
// What counts as opened. A document that was shown from its first line to its
// last, at once or in pages: its end alone is not enough, and neither is a `cat`
// of several that the tool cut. The hook keeps its own record, one file per
// session and subagent (each has a context of its own), because the transcript
// lags and a subagent's hook is given its parent's. The same script writes it
// from PostToolUse on Read, PostToolUse on a Bash command that prints the file
// (`cat`, `sed -n`, …; a search or a count is not a read), and
// InstructionsLoaded, when the tool loaded the rule by itself. A compaction
// takes all of them out of the conversation, and SessionStart says when there
// was one.
//
// What the shell writes. A heredoc, `sed -i` or a script is not refused, because
// its line does not say which files it will change. So the same script looks on
// Stop at the files that were written since its last look and gained more than a
// few lines, in a commit made here or in none yet, and holds the turn once with
// the documents for them that no agent of the session has opened or was asked
// for. What an agent opened before its compaction counts only for a file written
// before that. A file that still says what Write or Edit made of it is left out,
// because the edit was asked for its documents. A small one was asked for one of
// them alone, so the rest is asked for when the shell goes on with the file.
//
// What somebody writes while the session waits for a prompt is not the agent's,
// so UserPromptSubmit moves the look on. It does not when an agent was at work
// since the look. That is so after an interrupted turn, which has no Stop. The
// same goes for a subagent at work between two turns: Stop lists those that go
// on after the turn, and SubagentStart tells of one that a person starts.
// SubagentStop is no sign of one, because Claude Code's own helpers send it too,
// after most turns. One case goes by: a turn that another hook held, in which
// only the shell wrote, and that an interrupt or an error ended.
//
// It asks only for what it can stand behind: a file is never refused twice for
// the same document, a document is asked for on three files at most (an agent
// whose reading the hook cannot see is not held at every file), and an input
// it cannot read, a file outside a checkout or a record it cannot write lets the
// edit and the stop through. `OPPENHEIMER_RULES_FIRST=off` stands it down.
//
// With `--for` it prints the documents for some files: for tools without hooks,
// before writing. It says of a path that it has none, and ends with 2 for one in
// no checkout, or one that is written from the root and asked from a folder below
// it. `--help` shows the call.
// Cases are in `.agents/hooks/rules-first.test.mjs`. What holds the tables below
// to the repository is in `rules-first.tables.test.mjs`.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, normalize, relative, resolve } from 'node:path';
import { git, parentsOfNext, textOf } from './branch.mjs';
import { changeSince } from './change-since.mjs';
import { readCommandLine } from './command-line.mjs';
import { isGenerated } from './file-kinds.mjs';
import { located } from './git-guard.mjs';
import { isMain } from './is-main.mjs';

const RULE_FILES = '.agents/rules';
const MOST_DOCUMENTS = 3;
const MOST_FILES = 3;
const SMALL_EDIT_LINES = 3;

const TESTS = ['**/__tests__/**', '**/*.{spec,test}.{ts,tsx,mjs}', '**/*_test.go', 'e2e/**'];

const rule = (name) => `${RULE_FILES}/${name}.md`;

const LANDING_COPY = 'packages/translations/en/landing.json';

/**
 * The main document of an area: where a piece goes there and what to copy. Each with its files, and
 * after them the ones among those that another document is about.
 */
const GUIDES = [
  ['apps/api/CONTRIBUTING.md', ['apps/api/src/**/*.ts']],
  [
    'apps/api/ARCHITECTURE.md',
    ['apps/api/src/**/*.{module,entity}.ts', 'apps/api/src/{relay,links}/**/*.ts'],
  ],
  ['apps/web/ARCHITECTURE.md', ['apps/web/src/**/*.{ts,tsx}']],
  ['apps/mobile/ARCHITECTURE.md', ['apps/mobile/**/*.{ts,tsx}']],
  [
    'apps/landing/AGENTS.md',
    ['apps/landing/src/**/*.{astro,ts,css}', LANDING_COPY],
  ],
  ['packages/frontend/ARCHITECTURE.md', ['packages/frontend/{core,consumer}/src/**/*.{ts,tsx}']],
  ['packages/frontend/web/ARCHITECTURE.md', ['packages/frontend/web/src/**/*.{ts,tsx}']],
  ['packages/frontend/mobile/ARCHITECTURE.md', ['packages/frontend/mobile/src/**/*.{ts,tsx}']],
  ['packages/frontend/design-system/AGENTS.md', ['packages/frontend/design-system/**/*.{tsx,css}']],
  ['apps/runner/ARCHITECTURE.md', ['apps/runner/**/*.go']],
  ['packages/go/README.md', ['packages/go/**/*.go']],
  [
    'packages/shared/AGENTS.md',
    [
      'packages/shared/src/**/*.ts',
      'apps/runner/internal/{link/**/*,direct/**/*,daemon/link*,**/linkhandler/**/*}.go',
      'apps/runner/internal/sessions/adapters/terminal/**/*.go',
    ],
  ],
  ['packages/agents-sdk/AGENTS.md', ['packages/agents-sdk/**/*.{ts,mjs}']],
  ['apps/cli/AGENTS.md', ['apps/cli/src/**/*.ts']],
  ['apps/mcp/AGENTS.md', ['apps/mcp/src/**/*.ts']],
  ['apps/extension/AGENTS.md', ['apps/extension/**/*.{ts,tsx}']],
  // The landing page introduces the product, which is what this asks the console's copy not to do.
  [rule('interface-design'), ['packages/translations/**/*.json'], [LANDING_COPY]],
];

/** The rule files, each with the kind of file it decides something about; narrowest first. */
const RULES = [
  [rule('database-design'), ['apps/api/src/**/{migrations/**/*,*.orm-entity}.ts']],
  [
    rule('typeorm'),
    ['apps/api/src/**/{migrations/**/*,*.orm-entity}.ts', 'apps/api/src/**/*.repository.ts'],
  ],
  [rule('nestjs-di'), ['apps/api/src/**/*.{module,di-tokens}.ts']],
  [
    rule('rbac-roles'),
    [
      'apps/api/src/**/*.{resource,guard}.ts',
      'packages/shared/src/{permissions,constants}/**/*.ts',
      'packages/shared/src/schemas/{role,authz}.schema.ts',
    ],
  ],
  [
    rule('api-config'),
    ['apps/api/src/**/*.{controller,dto,config}.ts', 'apps/api/src/config/**/*.ts'],
  ],
  [
    rule('scopes-and-credentials'),
    [
      'apps/api/src/**/*.{controller,guard}.ts',
      'packages/shared/src/{scopes/**/*,schemas/api-token.schema}.ts',
    ],
  ],
  [
    rule('feature-flags'),
    [
      '{apps/api,packages/shared}/src/feature-flags/**/*.ts',
      'packages/frontend/*/src/**/feature-flags/**/*.ts',
      'scripts/**/*flag*.mjs',
    ],
  ],
  [rule('go'), ['{apps/runner,packages/go}/**/*.go']],
  [
    rule('integrations'),
    [
      'apps/api/src/**/infrastructure/**/*.ts',
      'apps/runner/internal/**/adapters/**/*.go',
      'packages/backend/{email,llm,storage}/src/**/*.ts',
    ],
  ],
  [
    rule('provider-integrations'),
    [
      'apps/api/src/**/infrastructure/**/*.ts',
      'packages/shared/src/schemas/{voice,voice-catalog,bot,cloud-agent}.schema.ts',
    ],
  ],
  [rule('backend-packages'), ['packages/backend/**/*.ts']],
  [
    rule('forms'),
    [
      'apps/web/src/**/{forms/*,*-form,*-form-*,*-field,*-editor,rename-*}.tsx',
      'apps/web/src/**/use-*-form.ts',
      'packages/frontend/core/src/validation/**/*.ts',
    ],
  ],
  [
    rule('client-state'),
    [
      'apps/{web/src,mobile,extension}/**/*.ts',
      'packages/frontend/{core,consumer,web}/src/**/*.ts',
    ],
  ],
  [
    rule('frontend-architecture'),
    [
      'apps/web/{units.cjs,src/routes/**/*.tsx,src/**/*.ts}',
      'packages/frontend/{core,consumer,web,mobile}/src/**/*.ts',
    ],
  ],
  [
    rule('frontend-ui'),
    [
      'apps/{web/src,web-showcase}/**/*.{tsx,css}',
      'apps/landing/src/**/*.{astro,css}',
      'packages/frontend/{web,design-system/web}/**/*.{tsx,css}',
    ],
  ],
  [rule('interface-design'), ['{apps/{web/src,mobile,extension},packages/frontend}/**/*.tsx']],
  [
    rule('edge-cases'),
    [
      'apps/{api/src,runner/internal}/**/domain/**/*.{ts,go}',
      'apps/api/src/**/*.{request.dto,util,processor}.ts',
      'packages/shared/src/{schemas,text,time,paging}/**/*.ts',
    ],
  ],
  [rule('nestjs-architecture'), ['apps/api/src/**/*.ts']],
  [rule('readable-code'), ['{apps,packages}/**/*.{ts,tsx}', 'scripts/**/*.mjs']],
];

/** What a spec is asked for instead: how a test is written, not what it tests. */
const TEST_RULES = [
  [rule('testing-backend'), ['{apps/api,packages/backend}/**/*.ts']],
  [
    rule('testing-frontend'),
    [
      '{apps/web,packages/frontend}/**/__tests__/**/*.{ts,tsx}',
      'packages/frontend/**/*.spec.{ts,tsx}',
    ],
  ],
  [rule('go'), ['{apps/runner,packages/go}/**/*.go']],
  ['e2e/README.md', ['e2e/**/*.ts']],
  [rule('readable-code'), ['{apps,packages}/**/*.{ts,tsx}', 'scripts/**/*.mjs']],
];

/** Every document that is asked for, by whichever table. */
export const DOCUMENTS = new Set(
  [...GUIDES, ...RULES, ...TEST_RULES].map(([document]) => document),
);

const GLOB = {
  '**/': '(?:.*/)?',
  '**': '.*',
  '*': '[^/]*',
  '?': '[^/]',
  '{': '(?:',
  ',': '|',
  '}': ')',
};

/** Whether `path` matches one of `globs`: `**` crosses directories, `{a,b}` is either. */
export function matches(path, globs) {
  return globs.some((glob) => {
    const source = glob.replace(/\*\*\/|\*\*|\W/g, (token) => GLOB[token] ?? `\\${token}`);
    return new RegExp(`^${source}$`).test(path);
  });
}

/** The documents a change to `path` (from the root of the checkout) is asked for, in order. */
export function documentsFor(path, { small = false } = {}) {
  if (isGenerated(path)) return [];
  const covering = (table) =>
    table
      .filter(([, files, but = []]) => matches(path, files) && !matches(path, but))
      .map(([document]) => document);
  const isTest = matches(path, TESTS);
  const rules = covering(isTest ? TEST_RULES : RULES);
  if (small) return rules.slice(0, 1);
  return [...(isTest ? [] : covering(GUIDES)), ...rules].slice(0, MOST_DOCUMENTS);
}

/** How many lines differ; the ones an edit repeats around its change to find its place do not. */
function linesChanged(before, after) {
  const old = before.split('\n');
  const now = after.split('\n');
  const shared = Math.min(old.length, now.length);
  let head = 0;
  while (head < shared && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < shared - head && old.at(-1 - tail) === now.at(-1 - tail)) tail += 1;
  return Math.max(old.length, now.length) - head - tail;
}

/** What `file` says after a Write, an Edit or a MultiEdit with this input. */
function textAfter(file, { content, edits, ...edit }) {
  if (content !== undefined) return content;
  const applied = (text, { old_string, new_string, replace_all }) => {
    // By a function, because in a text a `$&` stands for what was found.
    const put = () => new_string;
    return replace_all ? text.replaceAll(old_string, put) : text.replace(old_string, put);
  };
  return (edits ?? [edit]).reduce(applied, textOf(file) ?? '');
}

/**
 * What a text says, in short: its words, in any order. A formatter breaks lines, changes quotes,
 * adds brackets and sorts imports, and the words stay the same.
 */
function gistOf(text) {
  const words = text.match(/\w+/g) ?? [];
  return createHash('sha256').update(words.sort().join(' ')).digest('hex');
}

/** Whether a tool's input changes a few lines; a Write counts every line it writes. */
export function isSmall({ content = '', old_string = '', new_string = content, edits }) {
  const changes = edits ?? [{ old_string, new_string }];
  const lines = changes.map((change) => linesChanged(change.old_string, change.new_string));
  return lines.reduce((sum, count) => sum + count, 0) <= SMALL_EDIT_LINES;
}

/** The checkout `directory` is in: the nearest one with rule files, itself or above it, or null. */
function checkoutOf(directory) {
  if (existsSync(join(directory, RULE_FILES))) return directory;
  const above = dirname(directory);
  return above === directory ? null : checkoutOf(above);
}

const PRINTS = new Set([
  'cat',
  'nl',
  'bat',
  'batcat',
  'head',
  'tail',
  'sed',
  'awk',
  'less',
  'more',
]);

/**
 * `word` once for each value its variable takes in a `for`; any other variable
 * is anything, and so is one that is cut or has a default (`${f%.txt}`).
 */
function expand(word, loops) {
  const [variable, bare, braced] = word.match(/\$(?:(\w+)|\{([^}]*)\})/) ?? [];
  if (variable === undefined) return [word];
  return (loops.get(bare ?? braced) ?? ['*']).map((value) => word.replace(variable, value));
}

/** The Markdown files a shell line prints, as absolute paths or globs. */
export function printedBy(line, cwd) {
  const loops = new Map();
  return located(line, cwd).flatMap(({ words, directory }) => {
    if (words[0] === 'for' && words[2] === 'in') loops.set(words[1], words.slice(3));
    if (!words.some((word) => PRINTS.has(word))) return [];
    return words
      .flatMap((word) => expand(word, loops))
      .filter((word) => word.endsWith('.md'))
      .map((word) => (directory === null ? word : resolve(directory, word)));
  });
}

/**
 * All of a document. A page of one is its first line and the one after its last,
 * `Infinity` where nothing is left after it.
 */
const WHOLE = [1, Infinity];

/** The page of `document` in `output`: the longest run of its lines there, numbered or not. */
function pageIn(output, document) {
  const lines = readFileSync(document, 'utf8').trimEnd().split('\n');
  let [start, end] = [1, 1];
  let first = 1;
  for (const [at, line] of lines.entries()) {
    const next = at + 2;
    if (!output.includes(line)) first = next;
    else if (next - first > end - start) [start, end] = [first, next];
  }
  return [start, end > lines.length ? Infinity : end];
}

/** The documents a shell line printed, each with its page. */
function pagesPrinted({ tool_input, tool_response, cwd }) {
  const { stdout, persistedOutputPath } = tool_response ?? {};
  // Too long for an answer: the agent was shown a few lines of it and the name of a file.
  if (persistedOutputPath) return [];
  return printedBy(tool_input.command, cwd).flatMap((path) => {
    const root = checkoutOf(dirname(path));
    // Nothing here says what is in it, as on another machine.
    if (typeof stdout !== 'string' || root === null) return [[path, ...WHOLE]];
    return [...DOCUMENTS]
      .filter((document) => wasOpened(document, [path]))
      .map((document) => join(root, document))
      .filter(existsSync)
      .map((document) => [document, ...pageIn(stdout, document)]);
  });
}

/** The page that a Read showed. It stops at a limit it was given, or at the tool's own. */
function pageRead({ startLine = 1, numLines, totalLines, truncatedByTokenCap }) {
  const next = startLine + numLines;
  return truncatedByTokenCap || next < totalLines ? [startLine, next] : [startLine, Infinity];
}

/**
 * The documents an event shows the agent, each with its page. An answer in a
 * shape that is not known counts as all of it.
 */
function openedBy(event) {
  if (event.hook_event_name === 'InstructionsLoaded') return [[event.file_path, ...WHOLE]];
  if (event.tool_name === 'Bash') return pagesPrinted(event);
  if (event.tool_name !== 'Read') return [];
  return [[event.tool_input.file_path, ...pageRead(event.tool_response?.file ?? {})]];
}

/** What a line of a record says. The conversation has nothing from before the last `BEGAN`. */
const BEGAN = 'began';
/** A document, with the page of it that was shown. */
const OPENED = 'opened';
const ASKED = 'asked';
/** A file that Write or Edit was about to change, with the gist of what it says after that. */
const SEEN = 'seen';
/** When the files written in the checkout were last looked at, and what the session did since. */
const LOOKED = 'looked';
/** It waits for a prompt. */
const IDLE = 'idle';
/** It was given a prompt, or one of its agents worked without one. */
const AT_WORK = 'at work';

/** The tasks that Stop lists as still running and that have an agent, which can write files. */
const WITH_AN_AGENT = ['subagent', 'workflow'];

function recordOf({ session_id, agent_id = 'main' }) {
  const name = `${session_id}-${agent_id}`.replace(/[^A-Za-z0-9_-]/g, '');
  return join(tmpdir(), `oppenheimer-rules-first-${name}`);
}

/** The records of a session: the main agent's, and one for each subagent. */
function recordsOf(session_id) {
  const start = basename(recordOf({ session_id, agent_id: '' }));
  const names = readdirSync(tmpdir()).filter((name) => name.startsWith(start));
  return names.map((name) => join(tmpdir(), name));
}

/** Append, so that two hooks running at once lose nothing. */
function note(record, lines) {
  if (lines.length === 0) return;
  appendFileSync(record, lines.map((line) => `${line.join('\t')}\n`).join(''), { mode: 0o600 });
}

function linesOf(record) {
  if (!existsSync(record)) return [];
  const lines = readFileSync(record, 'utf8').split('\n');
  return lines.map((line) => line.split('\t'));
}

/** What the lines of one kind say, without the kind. */
function noted(lines, kind) {
  return lines.filter(([own]) => own === kind).map(([, ...said]) => said);
}

/** The `lines` of a record since the start of the conversation that its agent had at `time`. */
function conversationAt(lines, time) {
  const began = lines.findLastIndex(([kind, at]) => kind === BEGAN && Number(at) <= time);
  return lines.slice(began + 1);
}

/** The paths in `lines` that were shown whole, in one page or in several, whichever came first. */
function shownWhole(lines) {
  const pages = Map.groupBy(noted(lines, OPENED), ([path]) => path);
  return [...pages.keys()].filter((path) => {
    const inOrder = pages.get(path).map(([, first, next]) => [Number(first), Number(next)]);
    inOrder.sort(([a], [b]) => a - b);
    let unread = 1;
    for (const [first, next] of inOrder) if (first <= unread) unread = Math.max(unread, next);
    return unread === Infinity;
  });
}

/**
 * When the session last looked, and what it did since. Its first event counts as
 * the first look, whichever that is: a session that came here by `/cd` has no
 * SessionStart.
 */
function lastLook({ session_id }) {
  const record = recordOf({ session_id });
  const look = noted(linesOf(record), LOOKED).at(-1);
  if (look) return look;
  const first = [Date.now(), IDLE];
  note(record, [[LOOKED, ...first]]);
  return first;
}

/**
 * Whether one of the paths opened is `document`. The last segments are
 * compared, so a read in another checkout counts, and so do the names the
 * tools know a document by (`.claude/rules`, `CLAUDE.md`).
 */
function wasOpened(document, paths) {
  const depth = document.split('/').length;
  return paths.some((path) => {
    const own = path
      .replace('.claude/rules/', `${RULE_FILES}/`)
      .replace(/CLAUDE\.md$/, 'AGENTS.md');
    try {
      return matches(document, [own.split('/').slice(-depth).join('/')]);
    } catch {
      // Half a brace is no glob, and no document has one in its name.
      return false;
    }
  });
}

/** Whether the checkout at `root` has `document`, and none of the paths opened is it. */
function isUnread(root, document, opened) {
  return existsSync(join(root, document)) && !wasOpened(document, opened);
}

/** Whether `file` says what an edit made of it, by the `lines` of the session's records. */
function isSeen(file, lines) {
  const gist = gistOf(textOf(file));
  return noted(lines, SEEN).some(([path, own]) => path === file && own === gist);
}

/**
 * The documents that the end of a turn asks for because of `path`, as it is now: those that rule it
 * and that no agent opened or was asked for since the conversation began that wrote it. `records`
 * has the lines of each agent of the session.
 */
function owedFor(root, path, records) {
  const file = join(root, path);
  if (isSeen(file, records.flat())) return [];
  const { mtimeMs } = statSync(file);
  const known = records.map((lines) => conversationAt(lines, mtimeMs));
  const opened = known.flatMap(shownWhole);
  const asked = noted(known.flat(), ASKED).map(([document]) => document);
  return documentsFor(path).filter(
    (document) => !asked.includes(document) && isUnread(root, document, opened),
  );
}

/** The documents to refuse this edit for, noted as asked before it is refused. */
function missing(event, since) {
  const file = event.tool_input.file_path;
  const root = checkoutOf(dirname(file));
  if (root === null) return [];
  const path = relative(root, file);
  const record = recordOf(event);
  const known = conversationAt(linesOf(record), Date.now());
  const opened = shownWhole(known);
  const asked = noted(known, ASKED);
  const documents = documentsFor(path, { small: isSmall(event.tool_input) });
  const ask = documents.filter((document) => {
    const askedOn = asked.filter(([name]) => name === document).map(([, on]) => on);
    if (askedOn.includes(file) || askedOn.length >= MOST_FILES) return false;
    return isUnread(root, document, opened);
  });
  if (ask.length > 0) {
    note(
      record,
      ask.map((document) => [ASKED, document, file]),
    );
    return ask.map((document) => join(root, document));
  }
  // A small edit is asked for one document. The others are for the end of the turn to ask for,
  // where edits are not all that was written. Git is asked last, because it takes the longest.
  const isLeft =
    isWritten(root, path, since) &&
    owedFor(root, path, recordsOf(event.session_id).map(linesOf)).length > 0 &&
    writtenSince(root, since).includes(path);
  if (!isLeft) note(record, [[SEEN, file, gistOf(textAfter(file, event.tool_input))]]);
  return [];
}

function refusal(file, documents) {
  return [
    `Read ${documents.length === 1 ? 'this document' : 'these documents'} whole, with the Read tool and one at a time, then repeat the edit of ${file}:`,
    ...documents.map((document) => `- ${document}`),
    'They rule this kind of file. You are asked once for it: if you have already read them in this conversation, repeat the edit as it is.',
  ].join('\n');
}

/** What HEAD's reflog says of a commit made here. A pull, a merge or a rebase has other words. */
const MADE_HERE = /^commit( \(amend\))?:/;

/**
 * The files in the commits made here since `since`, each with the lines it
 * gained. One that moved is not listed.
 */
function committedSince(root, since) {
  const recent = `--since=${Math.floor(since / 1000)}`;
  const log = git(root, 'log', '-g', recent, '--format=%H%x09%gs').trim();
  const entries = log.split('\n').map((entry) => entry.split('\t'));
  // From where to where HEAD went by these commits; those that follow each other are one way.
  const ways = [];
  for (const [at, [to, how]] of entries.entries()) {
    if (!MADE_HERE.test(how)) continue;
    // The entry after it is older, and says where HEAD was before. An amend is compared with that
    // and not with its parent.
    const from = entries[at + 1]?.[0] ?? `HEAD@{${entries.length}}`;
    const later = ways.at(-1);
    if (later?.from === to) later.from = from;
    else ways.push({ from, to });
  }
  return ways.flatMap(({ from, to }) => {
    const numbers = git(root, 'diff', '-M', '--numstat', '-z', from, to);
    const files = [...numbers.matchAll(/(\d+)\t\d+\t([^\0]+)/g)];
    return files.map(([, lines, path]) => [path, Number(lines)]);
  });
}

/** Whether `path` has a document to open and was written in the checkout since `since`. */
function isWritten(root, path, since) {
  const file = join(root, path);
  return existsSync(file) && statSync(file).mtimeMs > since && documentsFor(path).length > 0;
}

/**
 * The files with a document to open that were written in the checkout at `root`
 * since `since`, whatever wrote them, and gained more than a few lines.
 */
function writtenSince(root, since) {
  const gained = new Map();
  const { paths, added } = changeSince(root, 'HEAD');
  for (const path of paths) if (isWritten(root, path, since)) gained.set(path, added(path).length);
  for (const [path, lines] of committedSince(root, since)) {
    if (isWritten(root, path, since)) gained.set(path, lines + (gained.get(path) ?? 0));
  }
  return [...gained.keys()].filter((path) => gained.get(path) > SMALL_EDIT_LINES);
}

/**
 * At the end of a turn, the documents that rule what the shell wrote since the
 * last look and that no agent of the session opened or was asked for, each with
 * its files. The first three are noted as asked, and this look as the last.
 */
function neverOpened({ session_id, cwd, background_tasks = [] }, since) {
  const root = checkoutOf(cwd);
  // A merge that waits for its commit holds files that nobody wrote here. No look is noted, so
  // that what was written before the merge is still looked at.
  if (root === null || parentsOfNext(root).length > 1) return [];
  const now = Date.now();
  const records = recordsOf(session_id).map(linesOf);
  const files = writtenSince(root, since);
  const owed = new Map(files.map((path) => [path, owedFor(root, path, records)]));
  const documents = [...new Set([...owed.values()].flat())];
  const goesOn = background_tasks.some(({ type }) => WITH_AN_AGENT.includes(type));
  note(recordOf({ session_id }), [
    [LOOKED, now, goesOn ? AT_WORK : IDLE],
    ...documents.slice(0, MOST_DOCUMENTS).map((document) => [ASKED, document]),
  ]);
  return documents.map((document) => ({
    document: join(root, document),
    files: files.filter((path) => owed.get(path).includes(document)),
  }));
}

/** The first files by name, and how many more there are. */
function listed(files) {
  const more = files.length > MOST_FILES ? ` and ${files.length - MOST_FILES} more` : '';
  return `${files.slice(0, MOST_FILES).join(', ')}${more}`;
}

function reminder(documents) {
  const asked = documents.slice(0, MOST_DOCUMENTS);
  const lines = [
    'The shell wrote files here, and nobody in this session had the documents open that rule them. A compaction closes what was read before it. Read each whole, with the Read tool and one at a time:',
    ...asked.map(({ document, files }) => `- ${document}, for ${listed(files)}`),
    'Then go over what you wrote there, and mend what does not follow them. Leave what somebody else wrote as it is, and say so. You are asked once for each document.',
  ];
  // One file of each is enough. The quotes are for the `$` in the name of a route.
  const others = documents.slice(MOST_DOCUMENTS).map(({ files: [file] }) => `'${file}'`);
  if (others.length > 0)
    lines.push(
      `More documents than these rule what the shell wrote. Read those too. This prints them: node .agents/hooks/rules-first.mjs --for ${[...new Set(others)].join(' ')}`,
    );
  return lines.join('\n');
}

/** What the hook answers an event with. Most are only noted. */
function answerTo(event) {
  const { hook_event_name, session_id, source, tool_name } = event;
  const [since, state] = lastLook(event);
  const isOfAnAgent = tool_name || hook_event_name === 'SubagentStart';
  // No prompt set that agent to work: another hook held its turn, or it is a subagent.
  if (isOfAnAgent && state === IDLE) note(recordOf({ session_id }), [[LOOKED, since, AT_WORK]]);
  if (hook_event_name === 'PreToolUse') {
    const documents = missing(event, Number(since));
    if (documents.length === 0) return null;
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: refusal(event.tool_input.file_path, documents),
      },
    };
  }
  if (hook_event_name === 'Stop') {
    // `stop_hook_active` is no reason to let the turn end. A reply from the console arrives as the
    // block of a Stop hook, so the turn that answers it has the flag too, and nothing would look at
    // it. A turn still comes to its end, because each document is asked for once.
    const documents = neverOpened(event, Number(since));
    return documents.length > 0 ? { decision: 'block', reason: reminder(documents) } : null;
  }
  if (hook_event_name === 'UserPromptSubmit') {
    if (state === IDLE) note(recordOf(event), [[LOOKED, Date.now(), AT_WORK]]);
    return null;
  }
  if (hook_event_name === 'SessionStart') {
    // One that is taken up again still has its conversation.
    if (source !== 'resume') note(recordOf(event), [[BEGAN, Date.now()]]);
    return null;
  }
  const pages = openedBy(event).filter(([path]) => path.endsWith('.md'));
  note(
    recordOf(event),
    pages.map((page) => [OPENED, ...page]),
  );
  return null;
}

function hook() {
  if (process.env.OPPENHEIMER_RULES_FIRST === 'off') return;
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    if (!event.session_id) return;
    const answer = answerTo(event);
    if (answer) process.stdout.write(JSON.stringify(answer));
  } catch {
    // It cannot tell what is being changed or what was read: the edit or the stop goes through.
  }
}

/** How many parts of a path exist, seen from a folder: the last ones may still have to be added. */
function partsThere(path, folder) {
  const parts = path.split('/');
  const starts = parts.map((_, at) => parts.slice(0, at + 1).join('/'));
  return starts.filter((start) => existsSync(resolve(folder, start))).length;
}

/** What is wrong with a path as it is written here, or null. */
function wrongWith(path, root) {
  // From the folder above a checkout every path of the repository ends up here.
  if (root === null) return `${resolve(path)} is in no checkout. Ask again from the root of yours.`;
  const here = process.cwd();
  // A name alone may be of a file that is about to be added here.
  const hasFolder = normalize(path).includes('/');
  if (!hasFolder || partsThere(path, root) <= partsThere(path, here)) return null;
  return `this reads as a path from the root of the checkout, and you ask from ${here}. Ask again from ${root}.`;
}

/** Prints the documents for `paths`, and says of each path without one that it has none, or what is wrong with it. */
function printFor(paths) {
  const documents = paths.flatMap((path) => {
    const file = resolve(path);
    const root = checkoutOf(dirname(file));
    const wrong = wrongWith(path, root);
    if (wrong) {
      console.error(`${path}: ${wrong}`);
      process.exitCode = 2;
      return [];
    }
    const own = documentsFor(relative(root, file));
    const there = own.map((document) => join(root, document)).filter(existsSync);
    if (there.length === 0)
      console.error(
        `${path}: no document to open first. For a folder, name the files in it, also those that you are about to add.`,
      );
    return there;
  });
  for (const document of new Set(documents)) console.log(relative(process.cwd(), document));
}

const USAGE = `
node .agents/hooks/rules-first.mjs --for <path>…   what to read before those files are changed
node .agents/hooks/rules-first.mjs                 the hook, with its payload on standard input
`;

if (isMain(import.meta.url)) {
  const { values, positionals } = readCommandLine(USAGE, {
    allowPositionals: process.argv.includes('--for'),
    options: { for: { type: 'boolean' } },
  });
  if (values.for) printFor(positionals);
  else hook();
}
