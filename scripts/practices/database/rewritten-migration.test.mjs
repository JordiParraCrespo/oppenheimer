import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, saidIn } from '../support/harness.mjs';
import rewritten from './rewritten-migration.mjs';

const practice = { ...rewritten, id: 'rewritten-migration' };

const PATH = 'apps/api/src/hosts/database/migrations/1798179403973-AddHostHold.ts';
const FIRST_SCHEMA = 'apps/api/src/database/migrations/initial-schema/hosts.ts';

/** A migration that main has. */
const RAN = `import { HELD } from './held';
/** A host can be held. */
class AddHostHold1798179403973 {
  async up(runner) { await runner.query('ALTER TABLE "host" ADD "heldAt" timestamptz'); }
  async down(runner) { await runner.query('ALTER TABLE "host" DROP "heldAt"', HELD); }
}`;

/** What is said when a branch makes `text` of it, or of what `main` has by then. */
function said(text, main = RAN, path = PATH) {
  assert.notEqual(text, main);
  return saidIn(practice, { [path]: text }, { [path]: main });
}

/** The same migration with these lines above its class. */
const under = (migration, ...lines) => migration.replace('class', `${lines.join('\n')}\nclass`);

const GONE =
  '// allow(rewritten-migration): the deployment has hosts that are gone, and it stops there';
const UNOWNED = GONE.replace('hosts that are gone', 'hosts with no owner');
const NEVER_RUN = /a database that ran it never runs what is changed here$/;
const SPENT = /; the reason above it is for what was changed the last time$/;

// A column added there would be on each new database, and never on the one that is deployed.
test('a migration that main has is a hit once it runs something else', () => {
  const statement = `await runner.query('CREATE INDEX "IDX_host_held" ON "host" ("heldAt")');`;
  for (const edit of [
    RAN.replace('timestamptz', 'timestamptz NOT NULL'),
    RAN.replace("timestamptz'); }", `timestamptz'); ${statement} }`),
    RAN.replace(/await runner[^;]+;/, ''),
    RAN.replace('ADD "heldAt"', 'ADD heldAt'),
    RAN.replace('timestamptz', "text DEFAULT ''"),
  ]) {
    const [what, ...more] = said(edit);
    assert.match(what ?? '', NEVER_RUN, edit);
    assert.deepEqual(more, []);
  }
});

test('and once it does the same in another order, for other rows or fewer times', () => {
  const inBatches = RAN.replace(
    'await runner',
    `const ROWS = 500;
    while (await isLeft(ROWS)) { if (ROWS > 900) return; await fill(-1); await index(); }
    await give([role, scope], 'host', 'org'); await runner`,
  );
  for (const [from, to] of [
    ['ROWS = 500', 'ROWS = 5_000'],
    ['ROWS > 900', 'ROWS >= 900'],
    ['if (ROWS > 900) return; ', ''],
    ['await fill(-1); await index();', 'await index(); await fill(-1);'],
    ['while (await', 'if (await'],
    ['fill(-1)', 'fill(+1)'],
    ['await index(); }', '} await index();'],
    ['[role, scope]', '[role], scope'],
    ["'host', 'org'", "'host org'"],
  ]) {
    const [what] = said(inBatches.replace(from, to), inBatches);
    assert.match(what ?? '', NEVER_RUN, to);
  }
});

// The first migration has its SQL there, so a column written into it is on no database that is deployed.
test('the first schema is part of one that ran', () => {
  const table = "export const hosts = { host: ['CREATE TABLE host (id uuid NOT NULL)'] };";
  const wider = table.replace('NOT NULL', 'NOT NULL, "heldAt" date');
  assert.match(said(wider, table, FIRST_SCHEMA)[0] ?? '', NEVER_RUN);
  // It has no class to point at.
  const hits = hitsIn(practice, { [FIRST_SCHEMA]: wider }, { [FIRST_SCHEMA]: table });
  assert.deepEqual(hits, [`${FIRST_SCHEMA}:1`]);
  assert.deepEqual(said(`/** The hosts. */\n${table}`, table, FIRST_SCHEMA), []);
  const seeded = "import { ROLES, TABLES } from './seed';\nexport const seed = [ROLES, TABLES];";
  const split = seeded.replace('ROLES, TABLES }', "ROLES } from './roles';\nimport { TABLES }");
  assert.deepEqual(said(split, seeded, FIRST_SCHEMA), []);
  // It ran on an empty database, so it never stopped at a row.
  assert.match(said(`${GONE}\n${wider}`, table, FIRST_SCHEMA)[0] ?? '', NEVER_RUN);
});

test('and once it has another name, under which it would run again', () => {
  const [what] = said(RAN.replace('AddHostHold1798179403973', 'HoldHosts1798179403973'));
  assert.match(what ?? '', /^was `AddHostHold1798179403973` on main/);
});

test('its comments, its layout, its imports, its types and its `down()` may change', () => {
  for (const edit of [
    RAN.replace('A host can be held.', 'A host can be held for a while.'),
    RAN.replace("query('ALTER", "query(\n    'ALTER"),
    RAN.replace(/'(ALTER TABLE "host") (ADD [^']+)'/, '`\n      $1\n      $2\n    `'),
    RAN.replace("'./held'", "'../held'"),
    RAN.replace('up(runner)', 'up(runner: QueryRunner): Promise<void>'),
    RAN.replace('/**', 'type Row = { id: string };\ninterface Rows { all: Row[] }\n/**'),
    RAN.replace('{\n  async', 'implements MigrationInterface {\n  public async'),
    RAN.replace(/await (runner[^;]+);/, '(await $1 as Row[])!;'),
    RAN.replace('DROP "heldAt"', 'DROP COLUMN IF EXISTS "heldAt"'),
  ]) {
    assert.deepEqual(said(edit), [], edit);
  }
});

// Regression: how many there were counted, so a `down()` that needed one import more was a hit.
test('and so may the number of its imports, whether it has a `down()`, and a text with a value in it', () => {
  const another = RAN.replace('import', "import { GONE } from './gone';\nimport");
  assert.deepEqual(said(another.replace('HELD);', 'HELD, GONE);')), []);
  const exported = RAN.replace('class', 'export class');
  assert.deepEqual(said(exported, exported.replace(/\n {2}async down.*/, '')), []);
  const filled = RAN.replace(/'(ALTER TABLE "host" ADD) [^']+'/, `\`$1 "\${HELD}" timestamptz\``);
  const onLines = filled
    .replace('`ALTER', '`\n      ALTER')
    .replace('timestamptz`', 'timestamptz\n    `');
  assert.deepEqual(said(onLines, filled), []);
  assert.match(said(filled.replace('timestamptz`', 'date`'), filled)[0] ?? '', NEVER_RUN);
  assert.match(said(filled.replace('ALTER TABLE', 'ALTER TABLE ONLY'), filled)[0] ?? '', NEVER_RUN);
});

// Regression: its author was told to write a new one, which never runs while this one still fails before it.
test('one that fails on the rows of a deployment is mended where it is, with the reason above it', () => {
  const mended = RAN.replace(
    'await runner',
    `await runner.query('DELETE FROM "host" WHERE gone'); await runner`,
  );
  assert.match(said(mended)[0] ?? '', NEVER_RUN);
  assert.deepEqual(said(under(mended, GONE)), []);
});

// Regression: the reason stayed above the class, and what was changed there a year later went by too.
test('the reason is for the change it came with, and the next change needs one of its own', () => {
  const main = under(RAN, GONE);
  const again = main.replace('timestamptz', 'timestamptz NOT NULL');
  assert.match(said(again, main)[0] ?? '', SPENT);
  assert.match(said(again.replace(GONE, `  ${GONE}`), main)[0] ?? '', SPENT);
  assert.match(said(again.replace('can be held', 'may be held'), main)[0] ?? '', SPENT);
  assert.deepEqual(said(main.replace('can be held', 'may be held'), main), []);
});

// Regression: all that stood under the reason was compared, so an edit of the header made it a new one.
test('nor does a header that says something else, or the same reasons in another layout, renew it', () => {
  const aboveHeader = RAN.replace('/**', `${GONE}\n// and so do its sessions\n/**`);
  const inHeader = RAN.replace('/** A host', `/**\n * ${GONE}\n * A host`);
  for (const main of [aboveHeader, inHeader]) {
    const again = main
      .replace('timestamptz', 'timestamptz NOT NULL')
      .replace('can be held', 'may be held')
      .replace('// and so', '//   and so');
    assert.match(said(again, main)[0] ?? '', SPENT, main);
  }
  // Its first line is what the reviewer of a new reason is shown.
  for (const lines of [
    [GONE],
    [GONE.replace(',', '')],
    [UNOWNED, GONE],
    [GONE, '// and so do its sessions', UNOWNED],
  ]) {
    const again = under(RAN, ...lines).replace('timestamptz', 'timestamptz NOT NULL');
    assert.match(said(again, under(RAN, GONE, UNOWNED))[0] ?? '', SPENT, lines.join(' '));
  }
});

// Regression: only the first line of the first reason was looked at, so whoever wrote theirs under it
// was told that it was the old one.
test('a new reason counts in the place of the old one, above it or under it', () => {
  const main = under(RAN, GONE);
  for (const lines of [[UNOWNED], [UNOWNED, GONE], [GONE, UNOWNED]]) {
    const again = under(RAN, ...lines).replace('timestamptz', 'timestamptz NOT NULL');
    assert.deepEqual(said(again, main), [], lines.join(' '));
  }
});

test('one that this branch adds is not asked: nothing ran it', () => {
  assert.deepEqual(saidIn(practice, { [PATH]: RAN }, {}), []);
});
