// The tables of the rules-first hook, held to the repository: a document that is
// gone, a rule file nobody is sent to, a rule asked for where its own `paths` do
// not reach, a `CLAUDE.md` with a text of its own. A change that touches no hook
// can break each of them, so `pnpm check:practices` runs this file on every branch.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DOCUMENTS, documentsFor, matches } from './rules-first.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

describe('the tables and the repository', () => {
  const tracked = (...globs) =>
    execFileSync('git', ['ls-files', '--', ...globs], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1e8,
    })
      .split('\n')
      .filter(Boolean);
  const pathsOf = (rule) => {
    const [, frontmatter] = readFileSync(join(ROOT, rule), 'utf8').split('---\n');
    return [...frontmatter.matchAll(/- "(.+)"/g)].map(([, glob]) => glob);
  };

  it('name documents that exist', () => {
    assert.deepEqual(
      [...DOCUMENTS].filter((document) => !existsSync(join(ROOT, document))),
      [],
    );
  });

  it('send someone to every rule file and every ARCHITECTURE.md', () => {
    const rules = readdirSync(join(ROOT, '.agents/rules')).map((name) => `.agents/rules/${name}`);
    assert.deepEqual(
      [...rules, ...tracked('*ARCHITECTURE.md')].filter((document) => !DOCUMENTS.has(document)),
      [],
      'give it a row in .agents/hooks/rules-first.mjs, with the kind of file it decides something about',
    );
  });

  it('ask for a rule only where its own paths reach', () => {
    const paths = new Map(
      [...DOCUMENTS]
        .filter((name) => name.startsWith('.agents/'))
        .map((name) => [name, pathsOf(name)]),
    );
    const astray = tracked().flatMap((file) =>
      documentsFor(file)
        .filter((document) => paths.has(document) && !matches(file, paths.get(document)))
        .map((document) => `${document} for ${file}`),
    );
    assert.deepEqual(astray, []);
  });

  // The hook counts a `CLAUDE.md` that was opened as the `AGENTS.md` beside it.
  it('find every `CLAUDE.md` a link to the `AGENTS.md` beside it', () => {
    const isLink = (path) =>
      lstatSync(path).isSymbolicLink() && normalize(readlinkSync(path)) === 'AGENTS.md';
    const files = tracked('*CLAUDE.md');
    assert.ok(files.length > 0, 'no CLAUDE.md was found');
    assert.deepEqual(
      files.filter((path) => !isLink(join(ROOT, path))),
      [],
      'move what it says into the AGENTS.md beside it, then, in its folder: ln -sf AGENTS.md CLAUDE.md',
    );
  });
});
