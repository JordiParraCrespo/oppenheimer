import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './unused-expression-index.mjs';

const MIGRATIONS = 'apps/api/src/inbox/database/migrations';
const ADDS = `${MIGRATIONS}/1798179403017-AddInboxReportSearch.ts`;
const REPOSITORY = 'apps/api/src/inbox/database/inbox-report.repository.ts';
const ENTITY = 'apps/api/src/inbox/database/inbox-report.orm-entity.ts';

/** Whether an index `on` the reports is a hit beside a repository that says `query`. */
function isHit(on, query, { create = 'CREATE INDEX', files = {}, above = '' } = {}) {
  const hits = hitsIn(
    { ...practice, id: 'unused-expression-index' },
    {
      [ENTITY]: `// GIN over ${on}\n@Entity('inbox_report') class InboxReportOrmEntity {}`,
      [ADDS]: `class AddInboxReportSearch {
async up(runner) {
${above}
await runner.query(\`${create} "IDX_inbox_report_search"
  ON "inbox_report" ${on}\`); }
async down(runner) { await runner.query('DROP INDEX "IDX_inbox_report_search"'); } }`,
      [REPOSITORY]: `const rows = await query.andWhere(\`${query} ILIKE :word\`).getMany();`,
      ...files,
    },
  );
  return hits.length > 0;
}

const WORDS = `USING GIN (("title" || ' ' || coalesce("answer", '')) gin_trgm_ops)`;

test('an expression that no query of the module says is a hit', () => {
  assert.ok(isHit(WORDS, `coalesce("answer", '') || ' ' || "title"`));
  assert.ok(isHit(WORDS, `"title" || '' || coalesce("answer", '')`));
  assert.ok(isHit('(lower("title"))', '"title"'));
  assert.ok(isHit('(lower("title"))', '"title"', { create: 'CREATE INDEX IF NOT EXISTS' }));
  assert.ok(isHit('("organizationId", (("externalId")::bigint) DESC)', '"externalId"'));
});

test('the same expression is not, however it is spaced, quoted and prefixed', () => {
  assert.ok(!isHit(WORDS, `(report."title"  ||  ' ' || COALESCE(report.answer, ''))`));
  assert.ok(!isHit(WORDS, `\${alias}."title" || ' ' || coalesce(\${alias}."answer",'')`));
  assert.ok(!isHit('("organizationId", (("externalId")::bigint) DESC)', 'r."externalId"::bigint'));
  assert.ok(!isHit(`(to_tsvector('simple', "body"))`, `to_tsvector('simple', report.body)`));
});

test('every expression of an index has to be said', () => {
  const both = '(lower("title"), "source", lower("body"))';
  assert.ok(isHit(both, 'lower(title)'));
  assert.ok(!isHit(both, 'lower(title) = lower(body)'));
});

test('a query of another module does not use it, nor one of a module inside this', () => {
  for (const module of ['mail', 'inbox/modules/mail']) {
    const elsewhere = `apps/api/src/${module}/database/mail.repository.ts`;
    const files = { [elsewhere]: "query.where('lower(title) = :title')" };
    assert.ok(isHit('(lower("title"))', 'title', { files }), module);
  }
});

test('an index over columns, one that is unique and one that is gone again are not', () => {
  assert.ok(!isHit(`("organizationId", "status") WHERE (lower("title") = 'x')`, 'title'));
  assert.ok(!isHit('(lower("title"))', 'title', { create: 'CREATE UNIQUE INDEX' }));
  const drops = (name) => ({
    [`${MIGRATIONS}/1798200000017-DropIt.ts`]: `class DropIt {
async up(runner) { await runner.query('DROP INDEX IF EXISTS "${name}"'); }
async down(runner) { await runner.query('CREATE INDEX "IDX_inbox_report_search" ON "inbox_report" ("title")'); } }`,
  });
  assert.ok(!isHit('(lower("title"))', 'title', { files: drops('IDX_inbox_report_search') }));
  assert.ok(isHit('(lower("title"))', 'title', { files: drops('IDX_inbox_report_status') }));
});

test('a table no module declares is a package’s, with its queries', () => {
  const text = 'await runner.query(`CREATE INDEX "IDX_outbox" ON outbox_message (lower(topic))`);';
  assert.deepEqual(hitsIn(practice, { [ADDS]: text }), []);
});

test('one whose column a later migration renamed says so', () => {
  const above = '// allow(unused-expression-index): `title` is `name` since RenameReportTitle.';
  assert.ok(!isHit('(lower("title"))', 'lower(name)', { above }));
});
