#!/usr/bin/env node
/**
 * Who notices a breach: each practice that refuses it, and each question that it
 * raises. Whoever writes a rule, or says in `held.json` how much of one is held,
 * finds it out here (`README.md`, "A line in the map"). The breach stays in a
 * folder of its own and nothing is written into the checkout.
 *
 * `--help` lists the commands.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textOf } from '../../.agents/hooks/branch.mjs';
import { changeSince } from '../../.agents/hooks/change-since.mjs';
import { readCommandLine } from '../../.agents/hooks/command-line.mjs';
import { isMain } from '../../.agents/hooks/is-main.mjs';
import { questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';
import { refusedIn } from './support/harness.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The text of each file under `folder`, by its path from there. */
function filesIn(folder) {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [relative(folder, path), textOf(path)]),
  );
}

function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/**
 * The questions that a branch raises which makes the files of `before` into the
 * ones of `after`, both by path. A small repository holds the two, so that git
 * says which lines are new, as it does for a review: one that only has another
 * place by now is among them, and comparing the lines by hand would pass it over.
 */
export function askedOf(after, before, questions) {
  const root = mkdtempSync(join(tmpdir(), 'try-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  try {
    git('init', '--quiet');
    write(root, before);
    git('add', '--all');
    const base = git('write-tree').trim();
    write(root, after);
    return raisedBy(changeSince(root, base), questions);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The files of the checkout that have one of `paths`, as they are there. */
function inTheCheckout(paths) {
  const texts = paths.map((path) => [path, textOf(join(ROOT, path))]);
  return Object.fromEntries(texts.filter(([, text]) => text !== null));
}

const USAGE = `
node scripts/practices/try.mjs <folder>   each practice that refuses a file in the folder, and each question
                                          that is asked about it, with its text: for the lines that are new
                                          or gone, or, where it has no pattern, for the file alone

Each file has the path in the folder that it would have in the repository: <folder>/apps/api/src/….
A practice may refuse another file than the one with the breach, as it does the controller of a handler
that raises a new error. That shows only when the other file is in the folder too.
What an import rule, a linter, the types or a spec refuses does not show here, nor what is asked about a
ledger that was raised.
`;

const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

if (isMain(import.meta.url)) {
  const { positionals } = readCommandLine(USAGE, { allowPositionals: true });
  const [folder = ''] = positionals;
  const files = isFolder(folder) ? filesIn(folder) : {};
  const paths = Object.keys(files);
  if (paths.length === 0) {
    console.error(`Name a folder with a file in it.\n\n${USAGE.trim()}`);
    process.exit(2);
  }
  const refused = await refusedIn(files);
  for (const path of paths) {
    const hits = refused.filter((hit) => hit.path === path);
    console.log(`\n${path}`);
    for (const { practice, line, what } of hits)
      console.log(`  ✗ ${practice}, line ${line}: ${what}`);
    if (hits.length === 0) console.log('  no practice refuses it');
  }
  for (const { id, ask, files: about } of askedOf(files, inTheCheckout(paths), questionsIn(ROOT))) {
    console.log(`\n? ${id}: ${about.join(', ')}\n  ${ask}`);
  }
}
