// The cases held to the practices alone, in seconds. `validate.mjs` holds them too, but it typechecks
// every case in a worktree. So it takes minutes and starts only where a case changed, and what a
// practice refuses in a case would show first on `main`. Mend the case, or add `M-practices` to its
// `mechanical` in `cases.json` where the breach is what it plants.
//   node --test scripts/evals/frontend-audit/practices.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { refusedIn } from '../../practices/support/harness.mjs';
import { caseFiles, caseFolder } from './cases.mjs';

/** What each file of a case says, by its path in the repository. */
function textsOf({ id }) {
  const textAt = (path) => readFileSync(join(caseFolder(id), path), 'utf8');
  return Object.fromEntries(caseFiles(id).map((path) => [path, textAt(path)]));
}

/**
 * The cases, two with a file at the same path in different groups. Some practices read the whole
 * checkout first, which takes seconds, and a group is read with it once.
 */
function inGroups(cases) {
  const groups = [];
  for (const each of cases) {
    const paths = Object.keys(each.files);
    const isFree = (group) => group.every(({ files }) => !paths.some((path) => path in files));
    const group = groups.find(isFree);
    if (group) group.push(each);
    else groups.push([each]);
  }
  return groups;
}

/** What is refused in a case that plants no such breach, or that nothing is in one that does. */
function wrongIn({ id, files, mechanical = [] }, refused) {
  const own = refused.filter(({ path }) => path in files);
  if (mechanical.includes('M-practices')) {
    return own.length > 0 ? [] : [`${id}: no practice refuses it`];
  }
  return own.map(
    ({ path, line, what, practice, fix }) =>
      `${id}: ${path}:${line} ${what}\n  ${practice}: ${fix}`,
  );
}

test('a case breaks a practice where its `mechanical` names M-practices, and nowhere else', async () => {
  const { cases } = JSON.parse(readFileSync(join(import.meta.dirname, 'cases.json'), 'utf8'));
  const wrong = [];
  for (const group of inGroups(cases.map((each) => ({ ...each, files: textsOf(each) })))) {
    const refused = await refusedIn(Object.assign({}, ...group.map(({ files }) => files)));
    for (const each of group.filter((one) => wrongIn(one, refused).length > 0)) {
      // Beside the others a case may repeat what one of them says.
      wrong.push(...wrongIn(each, await refusedIn(each.files)));
    }
  }
  assert.equal(wrong.join('\n'), '');
});

// What breaks this: it starts nothing, and its step in the pipeline passes.
test('the validation refuses what it does not know', () => {
  const command = [join(import.meta.dirname, 'validate.mjs'), '--case', 'no-such-case'];
  const { status, stderr } = spawnSync(process.execPath, command, { encoding: 'utf8' });
  assert.notEqual(status, 0);
  assert.match(stderr, /No case named no-such-case/);
});
