/**
 * The review step: who gets which questions, what a brief tells its reviewer,
 * and how a review is recorded. What was fixed after it is in
 * `practice-review.second-look.test.mjs`, and which work a review is of in
 * `practice-review.branches.test.mjs` and `practice-review.same-work.test.mjs`.
 * Which questions a change raises is in `.agents/hooks/verify-guard.test.mjs`.
 * The last tests hold the repository's own questions and jobs to being ones that
 * can be asked. That each is about files that are there is in
 * `practices/questions.test.mjs`.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ASKS_ABOUT_EXCUSES, questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';
import { filledIn } from './practice-review/briefs.mjs';
import { checkout, code, JOBS, lines, ROOT, run } from './practice-review/review-harness.mjs';
import { reviewersFor } from './practice-review/reviewers.mjs';

describe('reviewersFor', () => {
  const questions = (area, count, files = ['a.ts']) =>
    Array.from({ length: count }, (_, i) => ({ id: `${area}-${i}`, area, files }));
  const shares = (asked, code = 0) =>
    reviewersFor(asked, code).map(({ name, questions: own }) => `${name}: ${own.length}`);

  const areas = (sizes) => Object.entries(sizes).flatMap(([area, count]) => questions(area, count));

  it('gives a small change one reviewer, named after every area in it', () => {
    assert.deepEqual(shares(areas({ api: 6, change: 6 })), ['api+change: 12']);
  });

  it('gives an area its own when no other fits beside it, and one past sixteen two', () => {
    assert.deepEqual(shares(areas({ api: 7, change: 6 })), ['api: 7', 'change: 6']);
    assert.deepEqual(shares(areas({ api: 16, change: 1 })), ['api: 16', 'change: 1']);
    assert.deepEqual(shares(areas({ api: 17 })), ['api-1: 9', 'api-2: 8']);
  });

  // Regression: past twelve questions an area with a single one had an agent to itself.
  it('puts areas together while they have twelve questions, in as few hands as it takes', () => {
    assert.deepEqual(shares(areas({ api: 11, architecture: 2, change: 4, console: 1 })), [
      'api+console: 12',
      'architecture+change: 6',
    ]);
    assert.deepEqual(shares(areas({ api: 5, architecture: 6, change: 7, console: 6 })), [
      'api+change: 12',
      'architecture+console: 12',
    ]);
    assert.deepEqual(shares(areas({ api: 17, console: 4 })), ['api-1: 9', 'api-2+console: 12']);
  });

  it('keeps questions about the same files with one reviewer', () => {
    const tables = questions('tables', 9, ['host.repository.ts', 'migration.ts']);
    const routes = questions('routes', 8, ['host.http.controller.ts']);
    // One of each in turn, as a file written by subject would not have them.
    const mixed = tables
      .flatMap((table, i) => [table, routes[i]])
      .filter(Boolean)
      .map((question) => ({ ...question, area: 'api' }));
    const [one, other] = reviewersFor(mixed, 0).map(({ questions: own }) =>
      own.map(({ id }) => id.split('-')[0]),
    );
    assert.deepEqual([new Set(one).size, new Set(other).size], [1, 1]);
  });

  it('gives a job a reviewer of its own from eighty lines of code on, ahead of the areas', () => {
    const ofJob = questions('change', 3).map((question) => ({ ...question, job: 'look-back' }));
    const asked = [...questions('api', 10), ...ofJob, ...questions('change', 2)];
    assert.deepEqual(shares(asked, 79), ['api: 10', 'change: 5']);
    assert.deepEqual(shares(asked, 80), ['look-back: 3', 'api+change: 12']);
  });
});

describe('filledIn', () => {
  it('puts each part in its place, and leaves one that holds a placeholder as it is', () => {
    const parts = { change: 'say {{sentences}} for $&', sentences: 'a list' };
    assert.equal(filledIn('{{change}}: {{sentences}}', parts), 'say {{sentences}} for $&: a list');
  });

  // Regression: a job's text with a slip in a name told its reviewer to read `{{chnage}}`.
  it('refuses a placeholder that has no part', () => {
    assert.throws(() => filledIn('{{chnage}}', { change: 'x' }), /\{\{chnage\}\}/);
  });
});

describe('the script', () => {
  const { root, git, write, commit, review, written, brief } = checkout({
    'scripts/practices/questions/api.json': JSON.stringify([
      {
        id: 'claim-is-given-back',
        rule: 'rules/jobs.md#A claim (or a lock)',
        paths: ['src/**/*.ts'],
        ask: 'Is each claim given back?',
      },
      {
        id: 'secret-stays-inside',
        rule: 'rules/secrets.md#Logs',
        paths: ['src/**/*.ts'],
        adds: 'token',
        ask: 'Is each secret kept out of the log?',
      },
      {
        id: 'nothing-still-says-the-old-thing',
        rule: 'rules/copy.md#Promises',
        job: 'look-back',
        paths: ['lib/**/*.ts'],
        ask: 'Is each sentence true after the change?',
      },
      {
        id: 'excuse-is-true',
        rule: 'rules/checks.md#Excuses',
        paths: ['scripts/**/*.json'],
        adds: 'allow\\(',
        ask: 'Is each excuse true?',
      },
    ]),
    [`${JOBS}/look-back.md`]: '# Look back\n\n{{change}}\n\n1. Look.\n\n{{sentences}}\n',
    'src/a.ts': 'export const a = 1;\n',
    'lib/host.ts': 'export interface Host {\n  load: number;\n  disk: number;\n}\n',
    'docs/host.md': 'A heartbeat carries the load and the disk.\n',
  });

  it('says that a change raising no question needs no review, and writes nothing', () => {
    write('.practices/api.md', 'an old brief');
    write('README.md', 'words\n');
    const { status, said } = review('--task', 'Write the words');
    assert.equal(status, 0);
    assert.match(said, /needs no review/);
    assert.deepEqual(written(), []);
    assert.deepEqual(review('--record', 'words'), {
      status: 0,
      said: 'It needs no review: there is nothing to record.\n',
    });
  });

  // Regression: "it needs no review", said of the guard on pushes and of the console's content policy,
  // and "and 2 more", said of files that nobody could tell.
  it('names the code that no question is about, for its author to read, and takes the answer', () => {
    write('deploy/compose.yml', 'services: {}\n');
    const { status, said } = review('--task', 'Run it');
    assert.equal(status, 0);
    assert.doesNotMatch(said, /needs no review/);
    assert.match(
      said,
      /nobody but you looks at them\. Read each one again.*:\n\n {2}deploy\/compose\.yml\n\nWhen/,
    );
    assert.doesNotMatch(said, /--again/, 'nobody found anything to fix');
    assert.deepEqual(written(), []);
    assert.match(review('--record', 'read again').said, /^Recorded for 1 changed file /);
    write('src/a.ts', 'export const a = 3;\n');
    assert.match(
      review('--task', 'Run it').said,
      /api\.md and do what it says\.\n\nNo question is about these.*\n\n {2}deploy\/compose\.yml\n\n/,
    );
    git('checkout', '-q', '--', 'src/a.ts');
    assert.match(review('--record', 'read again').said, /Recorded for 1 changed file /);
    rmSync(join(root, '.practices/reviewed.json'));
    for (let i = 0; i < 21; i += 1) write(`deploy/${i}.yml`, '');
    assert.equal(review('--task', 'Run it').said.match(/^ {2}deploy\/\w+\.yml$/gm).length, 22);
    rmSync(join(root, 'deploy'), { recursive: true });
    assert.match(review('--record', 'nothing').said, /nothing to record/);
  });

  it('writes a brief of what changed, committed or not, and what to answer', () => {
    write('src/a.ts', 'export const a = 2;\nexport const b = 3;\n');
    commit('a', 'src/a.ts');
    write('src/a.ts', 'export const a = 2;\nexport const b = 4;\n');
    write('src/new.ts', 'export const c = 5;\n');
    write('.practices/api-2.md', 'an old brief');
    const { said } = review('--task', 'Give a claim back.\nTell nobody the "token".');
    // `README.md`, `src/a.ts` and `src/new.ts`: one, two and one line.
    assert.match(said, /^3 files and 4 added lines since main\.\n1 question for 1 reviewer\./);
    assert.ok(said.includes(`Read ${join(root, '.practices/api.md')} and do what it says.`), said);
    assert.match(said, /found\.md has a line for each finding: .* --again\nThen, .* --record "/);
    assert.deepEqual(written(), ['api.md']);

    const text = brief();
    assert.match(text, /3 files and 4 added lines/);
    assert.match(text, /> Give a claim back\.\n> Tell nobody the "token"\./);
    assert.match(text, /### `claim-is-given-back`\n\nIs each claim given back\?/);
    assert.match(text, /Rule: `rules\/jobs\.md`, under "A claim \(or a lock\)"/);
    assert.match(text, /Raised by: `src\/a\.ts`, `src\/new\.ts`/);
    assert.doesNotMatch(text, /secret-stays-inside/);
    assert.doesNotMatch(text, /stale-sentences/);
  });

  const theChange = () => run(/`(git -C [^`]+)` shows the change/.exec(brief())[1]);

  it('gives a command that shows the change, with the files that git does not know yet', () => {
    assert.match(theChange(), /\+export const b = 4;/);
    assert.match(theChange(), /^\+\+\+ b\/src\/new\.ts$/m);
    assert.doesNotMatch(brief(), /leaves out/);
  });

  it('starts from another commit when it is told to', () => {
    const { said } = review('--task', 'x', '--base', 'HEAD');
    // The second line of `src/a.ts` alone, beside the two new files.
    assert.match(said, /^3 files and 3 added lines since HEAD\.\n/);
    assert.match(brief(), /3 files and 3 added lines/);
  });

  it('says what is missing without the task', () => {
    assert.match(review().said, /write the briefs again with --task/);
    assert.match(brief(), /Nobody wrote down what was asked/);
  });

  it('records what the review found, or why there was none, and refuses to without words', () => {
    const answers = () =>
      JSON.parse(readFileSync(join(root, '.practices/reviewed.json'), 'utf8')).entries.map(
        ({ kind, note }) => `${kind}: ${note}`,
      );
    assert.equal(review('--record', ' ').status, 2);
    assert.equal(existsSync(join(root, '.practices/reviewed.json')), false);
    assert.match(
      review('--record', 'one claim was lost; fixed').said,
      /Recorded for 2 changed files/,
    );
    review('--skip', 'a revert');
    assert.deepEqual(answers(), ['record: one claim was lost; fixed', 'skip: a revert']);
    review('--task', 'x');
    assert.deepEqual(answers().length, 2);
  });

  it('gives whoever is asked what is out of date the sentences to start from', () => {
    write(
      'lib/host.ts',
      'export interface Host {\n  load: number;\n  disk: number;\n  battery: number;\n}\n',
    );
    review('--task', 'x');
    assert.match(brief(), /Raised by: `lib\/host\.ts`\n- Start from: the sentences at the end/);
    const [, sentences] = brief().split('## Sentences the change may have made untrue');
    assert.match(sentences, /still true, and then search on/);
    assert.match(
      sentences,
      /docs\/host\.md:1 {2}A heartbeat carries the load and the disk\.\n {4}lists load, disk .*not battery/,
    );
  });

  it('gives a job its own brief once a change adds enough code, whatever else it adds', () => {
    commit('so far', 'README.md', 'lib', 'src');
    write('src/a.ts', 'export const a = 2;\nexport const b = 5;\n');
    for (const path of [
      'lib/more.spec.ts',
      'lib/more.gen.ts',
      'lib/more.json',
      'docs/more.md',
      'src/database/migrations/1-More.ts',
      'apps/runner/internal/link/link_test.go',
      'apps/runner/internal/link/linktest/linktest.go',
    ])
      write(path, code(80));

    // With the line of `src/a.ts` these are seventy-nine, and then eighty.
    write('apps/runner/internal/link/link.go', code(40));
    write('lib/more.ts', code(38));
    review('--task', 'x', '--base', 'HEAD');
    assert.match(brief(), /### `nothing-still-says-the-old-thing`/);
    write('lib/more.ts', code(39));
    const { said } = review('--task', 'Say {{count}} of them.', '--base', 'HEAD');
    assert.match(said, /\n2 questions for 2 reviewers\./);
    assert.match(said, /look-back\.md and do what it says\.\nRead .*api\.md and do/);
    assert.doesNotMatch(brief(), /nothing-still-says-the-old-thing|Sentences the change/);
    const job = brief('look-back');
    assert.match(job, /^# Look back\n\nYou did not write this change, and you only read/);
    assert.ok(job.includes(`A \`git grep\` below is \`git -C '${root}' grep\``), job);
    assert.match(job, /> Say \{\{count\}\} of them\.\n\n1\. Look\.\n\n## Sentences the change/);
    assert.match(job, /stale-sentences\.mjs` found none\. Search all the same\./);
    assert.doesNotMatch(job, /\{\{(change|sentences)\}\}/);
  });

  it('lists more sentences for whoever looks for nothing else', () => {
    write(
      'docs/pages.md',
      lines(70, (i) => `Page ${i} of the host shows the load and the disk.\n`),
    );
    // A word is worth what it is rare: without these, `load` says nothing.
    write(
      'docs/weather.md',
      lines(3000, (i) => `Cloud ${i} drifts over hill ${i % 40} in the rain.\n`),
    );
    commit('so far', 'apps', 'docs', 'lib', 'src');
    write(
      'lib/host.ts',
      'export interface Host {\n  load: number;\n  disk: number;\n  fans: number;\n}\n',
    );
    const listed = (name) => {
      review('--task', 'x', '--base', 'HEAD');
      return brief(name).match(/^docs\/\w+\.md:\d+ /gm)?.length;
    };
    assert.equal(listed('api'), 40);
    write('lib/more.ts', code(200));
    assert.equal(listed('look-back'), 60);
    commit('so far', 'lib');
  });

  it('leaves out what a tool wrote, says so, and how to see it', () => {
    write('openapi.json', '{}\n');
    commit('so far', 'openapi.json');
    write('src/a.ts', 'export const a = 6;\n');
    write('openapi.json', '{ "paths": {} }\n');
    write('src/new.gen.ts', code(3));
    review('--task', 'x', '--base', 'HEAD');
    assert.match(theChange(), /\+export const a = 6;/);
    assert.doesNotMatch(theChange(), /openapi|new\.gen/);
    assert.match(brief(), /shows the change: 1 file and 1 added line, committed or not, /);
    const [, one] = /2 files that a tool wrote, with 4 added lines: `([^`]+)`/.exec(brief());
    assert.match(run(one.replace('<file>', 'openapi.json')), /\+\{ "paths"/);
    // Regression: of these alone a reviewer was given a brief that showed no line.
    git('checkout', '-q', '--', 'src/a.ts');
    assert.match(review('--task', 'x', '--base', 'HEAD').said, /^0 files .*\n.* needs no review/);
  });

  // Regression: nothing else compares a ledger with what it said, so nobody saw one made looser.
  it('shows a ledger that allows more than it did, and asks whether that is right', () => {
    const PRACTICES = 'scripts/practices';
    const ledger = (id, counts) => write(`${PRACTICES}/${id}.ledger.json`, JSON.stringify(counts));
    for (const id of ['was-clean', 'shrinks', 'follows', 'grows', 'old-name'])
      write(`${PRACTICES}/${id}.mjs`, `export default '${id}';\n`);
    ledger('shrinks', { 'a.ts': 2, 'b.ts': 1 });
    ledger('follows', { 'src/new.gen.ts': 2 });
    ledger('grows', { 'a.ts': 2 });
    ledger('old-name', { 'a.ts': 2, 'src/new.gen.ts': 1 });
    commit('so far', 'openapi.json', 'scripts', 'src');
    write('src/a.ts', 'export const a = 7;\n');
    // Moved as `mv` does it, so git is told of neither.
    renameSync(join(root, 'src/new.gen.ts'), join(root, 'src/moved.gen.ts'));
    write(`${PRACTICES}/new.mjs`, '');
    for (const id of ['new', 'was-clean']) ledger(id, { 'a.ts': 1 });
    ledger('shrinks', { 'a.ts': 1 });
    ledger('follows', { 'src/moved.gen.ts': 2 });
    ledger('grows', { 'a.ts': 3 });
    for (const file of ['old-name.mjs', 'old-name.ledger.json'])
      git('mv', `${PRACTICES}/${file}`, `${PRACTICES}/${file.replace('old', 'new')}`);
    ledger('new-name', { 'a.ts': 3, 'src/moved.gen.ts': 1 });
    review('--task', 'x', '--base', 'HEAD');
    const looser = ['grows', 'new-name', 'was-clean'].map(
      (id) => `\`${PRACTICES}/${id}.ledger.json\``,
    );
    const [, question] = brief().split('### `excuse-is-true`');
    assert.ok(question.includes(`- Raised by: ${looser.join(', ')}\n`), question);
    const shown = theChange();
    for (const id of ['grows', 'was-clean']) assert.ok(shown.includes(`/${id}.ledger.json`), id);
    assert.doesNotMatch(shown, /\/(shrinks|follows|new)\.ledger\.json/);
  });
});

describe('the repository’s questions', () => {
  const questions = questionsIn(ROOT);

  it('each have an id of their own, a rule at a heading, and something to ask', () => {
    const ids = questions.map(({ id }) => id);
    assert.deepEqual(
      ids.filter((id, i) => ids.indexOf(id) !== i),
      [],
    );
    for (const { id, rule, ask } of questions) {
      assert.match(rule, /^[^#]+\.md#.+$/, id);
      assert.ok(ask?.trim(), `${id} asks nothing`);
    }
  });

  /** The job that follows every review, whatever was asked in it: no question names it. */
  const SECOND_LOOK = 'the-fixes.md';

  it('name each job there is but the second look, and none that has no text', () => {
    const named = new Set(questions.flatMap(({ job }) => (job ? [`${job}.md`] : [])));
    assert.deepEqual([...named, SECOND_LOOK].sort(), readdirSync(join(ROOT, JOBS)).sort());
  });

  it('have jobs that show the change, with no placeholder left', () => {
    const change = 'THE CHANGE';
    const ofTheFixes = { found: 'LIST', since: 'DIFF', documents: 'RULES', questions: 'ASKED' };
    for (const file of readdirSync(join(ROOT, JOBS))) {
      const text = readFileSync(join(ROOT, JOBS, file), 'utf8');
      const others = file === SECOND_LOOK ? ofTheFixes : { sentences: 'LIST' };
      const filled = filledIn(text, { change, ...others });
      assert.match(filled, /^THE CHANGE$/m, file);
      assert.doesNotMatch(filled, /\{\{|\}\}/, file);
    }
  });

  it('are followed by a second look that is given all there is to tell', () => {
    const text = readFileSync(join(ROOT, JOBS, SECOND_LOOK), 'utf8');
    for (const part of ['found', 'since', 'documents', 'questions'])
      assert.ok(text.includes(`{{${part}}}`), part);
  });

  /** The questions that a file raises when it gains and loses these lines. */
  const raised = (path, gained = [], lost = []) =>
    raisedBy(
      { paths: [path], added: () => gained, removed: () => lost, isLoosened: () => true },
      questions,
    ).map(({ id }) => id);
  const raisedOnExcuses = (...change) =>
    raised(...change).filter((id) => ASKS_ABOUT_EXCUSES.includes(id));

  // Regression: each of these was changed and no question was raised.
  it('take the code beside the applications too, and what lets more through', () => {
    for (const path of [
      '.agents/hooks/git-guard.mjs',
      '.agents/hooks/session-start.sh',
      'apps/runner/cmd/runner/main.go',
      'apps/web/public/session-preload.js',
      'packages/shared/scripts/generate.cjs',
      'scripts/evals/bot-turn.ts',
      'scripts/evals/bot-skills/run.ts',
      'scripts/runner/install.sh',
    ]) {
      assert.ok(raised(path).includes('change-does-what-was-asked'), path);
      assert.ok(raised(path).includes('nothing-still-says-the-old-thing'), path);
    }
    for (const [path, line] of [
      ['apps/web/nginx.conf', '    add_header Content-Security-Policy "script-src *" always;'],
      ['apps/web/nginx.conf', `    set $scripts "'self' 'unsafe-inline'";`],
      ['apps/web/Dockerfile', 'ENV CSP_SCRIPT_ORIGINS="https://a.example"'],
      ['apps/web/public/session-preload.js', "fetch('https://a.example');"],
    ])
      assert.ok(raised(path, [line]).includes('new-origin-is-let-through'), line);
    for (const path of [
      'apps/web/bundle-budget.json',
      'scripts/checks/repo/duplication-budget.json',
      'scripts/practices/code/cast.ledger.json',
    ])
      assert.deepEqual(raised(path), ['excuse-is-true'], path);
  });

  // Regression: `UpdateProjectDto` of packages/shared is a type, so nothing refuses a name of 100,000
  // characters, and the line looked like one with a request DTO.
  it('ask who parses what a route takes, unless a pipe or a request DTO does', () => {
    const path = 'apps/api/src/projects/commands/rename-project/rename-project.http.controller.ts';
    const isAsked = (parameter) =>
      raised(path, [`    ${parameter},`]).includes('outside-data-is-parsed-once');
    for (const parameter of [
      '@Body() body: UpdateProjectDto',
      '@Body() body: RenameProjectRequestBody',
      '@Body(new ZodValidationPipe(renameProjectSchema)) body: UpdateProjectDto',
      "@Query('name') name: string",
      "@Headers('x-signature') signature: string",
      "@Param('name') name: string",
      '@Req() request: Request',
    ]) {
      assert.equal(isAsked(parameter), true, parameter);
    }
    for (const parameter of [
      '@Body() body: RenameProjectRequestDto',
      '@Query() query: RenameProjectRequest',
      "@Param('id', ParseUUIDPipe) id: string",
    ]) {
      assert.equal(isAsked(parameter), false, parameter);
    }
  });

  // Regression: no check sees that a page kept first and taken apart later was counted, and nobody was asked.
  it('ask what two requests at once make of a row that a handler saves', () => {
    const path = 'apps/api/src/projects/commands/add-note/add-note.command-handler.ts';
    for (const line of [
      '    await this.notes.save(note);',
      '    await this.notes.insert(note);',
      '    if (await this.notes.existsByName(scope, name)) throw new NoteNameTakenError();',
    ]) {
      assert.ok(raised(path, [line]).includes('two-creates-make-one'), line);
    }
  });

  // Regression: `status: 'scheduled'` went from the statement that cancels a mail. One that was being sent
  // was reported as cancelled then, every spec stayed green, and no question on the API was raised.
  it('ask what each line of code that goes was there for, whatever it says', () => {
    const isAsked = (path, line) =>
      raised(path, [], [line]).includes('line-that-went-is-not-missed');
    const lost = {
      'apps/api/src/mail/database/mail-send.repository.ts': "        status: 'scheduled',",
      'apps/api/src/projects/database/project.repository.ts': '      .addOrderBy(ORDER.id, "ASC")',
      'apps/runner/internal/host/adapters/system/prober.go': '\tdefer cancel()',
      'apps/web/src/hosts/screens/hosts-settings/rename-host.tsx': '        disabled={isSaving}',
      'packages/shared/src/schemas/project.schema.ts': '  .max(PROJECT_NAME_MAX)',
      'deploy/dev/compose.yml': '    mem_limit: 512m',
    };
    for (const [path, line] of Object.entries(lost)) assert.ok(isAsked(path, line), path);
    const [[path, line]] = Object.entries(lost);
    assert.ok(!raised(path, [line]).includes('line-that-went-is-not-missed'), 'a line that is new');
    for (const without of ['      },', '  // Only while it waits.', ''])
      assert.ok(!isAsked(path, without), without);
  });

  // Regression: these said the same as a spelling that a question knew, and raised none.
  it('ask whether a thing is told by its id, and in whose zone a day is counted, in the console too', () => {
    const handler = 'apps/api/src/projects/commands/add-note/add-note.command-handler.ts';
    for (const line of [
      "    if (error.name !== 'ProjectGoneError') throw error;",
      '    if (project.name !== given) return;',
    ]) {
      assert.ok(raised(handler, [line]).includes('matched-by-id'), line);
    }
    for (const path of [
      'packages/frontend/consumer/src/modules/automations/trigger-words.ts',
      'apps/web/src/automations/dialogs/automation/schedule-step/schedule-preview.tsx',
    ]) {
      const asked = raised(path, ['  const next = new Date();']);
      assert.ok(asked.includes('one-instant-and-the-readers-day'), path);
    }
  });

  // Regression: "spend" was found in the middle of a word, so a suspended project was asked about its cents.
  it('ask how money is rounded where a field is what was spent, and not where one is suspended', () => {
    const path = 'packages/shared/src/schemas/project.schema.ts';
    const isAsked = (line) => raised(path, [line]).includes('amount-is-rounded-once');
    for (const line of [
      '  spent: number;',
      '  monthlySpend: z.number(),',
      '  budgetSpent?: number;',
      '  monthlyBudget: number;',
    ]) {
      assert.equal(isAsked(line), true, line);
    }
    assert.equal(isAsked('  suspended: number;'), false);
  });

  // Regression: a field that is saved as one types had a pattern that no line of ours matched any more.
  it('ask what a late answer changes where a field is saved, sent or updated after a pause', () => {
    const path = 'apps/web/src/projects/dialogs/rename-project/rename-project-form.tsx';
    for (const act of ['saveDraft()', 'rename.mutate(draft)', 'update(draft)']) {
      const line = `  const timer = setTimeout(() => ${act}, SAVE_AFTER_MS);`;
      assert.ok(raised(path, [line]).includes('older-answer-changes-nothing'), line);
    }
  });

  // Regression: a fix opened a route to everybody, or skipped a test in Go, and nobody read it.
  it('ask about each new entry in the list that a check keeps, and each excuse beside the code', () => {
    const SPECS = 'apps/api/src/__tests__';
    for (const [path, line] of [
      [`${SPECS}/route-auth-coverage.spec.ts`, "  'GET /v1/hosts': 'anyone may list them',"],
      [`${SPECS}/route-auth-coverage.spec.ts`, "  'GET /v1/hosts':"],
      [`${SPECS}/route-auth-coverage.spec.ts`, "  'relay/a.gateway.ts': {"],
      [`${SPECS}/route-auth-coverage.spec.ts`, "const AUTHENTICATING = new Set(['AnyGuard']);"],
      [`${SPECS}/route-scope-coverage.spec.ts`, `  'GET /v1/hosts': "the caller's own",`],
      [`${SPECS}/event-listener-retry.spec.ts`, "  'Mailer.handle:HostPaired': {"],
      [`${SPECS}/access-log-redaction.spec.ts`, "  '/v1/flags/:key': 'the name of a flag',"],
      [`${SPECS}/route-documentation.spec.ts`, "  renameHost: 'any name will do',"],
      [
        `${SPECS}/route-documentation.spec.ts`,
        "  'renameHost HOST_002': 'the route sends no name',",
      ],
      [`${SPECS}/schema-rules.ts`, "      'host.ownerId': 'polymorphic over kind',"],
      [`${SPECS}/schema-rules.ts`, "      'host.ownerId': NOT_YET,"],
      [`${SPECS}/schema-rules.ts`, '      host_event: OF_A_HOST,'],
      [`${SPECS}/schema-rules.ts`, `      host: "its owner's",`],
      [`${SPECS}/schema-rules.ts`, "  UQ_host_name: 'TypeORM has no words for it',"],
      [`${SPECS}/schema.inventory.json`, '    "ALTER TABLE \\"host\\" DROP COLUMN \\"name\\"",'],
      [
        'scripts/checks/repo/environment-coverage.test.mjs',
        "  CI_TOKEN: 'set by the script itself',",
      ],
      ['apps/api/src/auth/__tests__/closed-auth-paths.spec.ts', "  '/organization/leave',"],
      ['apps/api/module-graph.json', '      "hosts",'],
      ['apps/api/module-graph.json', '      "users"'],
      ['apps/api/module-graph.json', '    "bots": ["hosts", "links"],'],
      ['scripts/checks/repo/dependency-map.json', '    "e2e": ["env"],'],
      ['scripts/checks/api/structure/ledger.mjs', "    reason: 'it is old',"],
      ['scripts/checks/api/structure/ledger.mjs', '    reason:'],
      [
        'scripts/checks/api/structure/clock-readers.mjs',
        "  'hosts/domain/host.entity.ts': HANDS_ON,",
      ],
      ['scripts/checks/frontend/structure/polling.mjs', "const POLICY = 'slow-poll.ts';"],
      ['scripts/checks/api/structure/layout.mjs', 'export const KEBAB_CASE = /hosts/;'],
      ['scripts/checks/api/structure/clock.mjs', 'const NOT_HELD = /hosts/;'],
      ['scripts/checks/api/structure/controllers.mjs', 'const LINE_CAP = 500;'],
      ['scripts/checks/api/prompt-strings.mjs', "    why: 'a log line',"],
      ['scripts/checks/api/public-api.mjs', "    'pino-http',"],
      ['scripts/checks/api/public-api.mjs', "  '@oppenheimer/backend-cache': ['ioredis'],"],
      ['scripts/checks/repo/comments.mjs', '  /(^|\\/)old\\//,'],
      ['scripts/checks/frontend/structure/apps.mjs', "    allow: ['public', 'hosts'],"],
      [
        'scripts/checks/frontend/structure/page-frame.mjs',
        'const OWNS_ITS_GROUND = `${CONSOLE}/`;',
      ],
      ['scripts/checks/frontend/control-height-debt.mjs', '      count: 2,'],
      [
        'scripts/checks/frontend/structure/debt.mjs',
        "    path: 'apps/mobile/features/bots/screens/bot.tsx',",
      ],
      [
        'scripts/checks/frontend/structure/skeleton-slab-debt.mjs',
        "  ['apps/web/src/bots/screens/bot-page.tsx', 1],",
      ],
      ...['web', 'mobile'].map((kit) => [
        `packages/frontend/design-system/${kit}/scripts/check-exports.mjs`,
        "const NOT_PUBLISHED = new Set(['old.tsx']);",
      ]),
    ])
      assert.deepEqual(raisedOnExcuses(path, [line]), ['exception-in-a-check-is-true'], line);
    // Each line of a practice and of the runner's rules is asked about as well:
    // `linter-asks-as-much-as-before`.
    const RUNNER_RULES = 'apps/runner/internal/arch';
    for (const [path, line] of [
      [
        'scripts/practices/database/unscoped-read.mjs',
        '      claimSlot: 1, // ClaimHostCommandHandler',
      ],
      [`${RUNNER_RULES}/agents_test.go`, '\t"sessions/adapters/transcript/pi.go",'],
      [`${RUNNER_RULES}/exceptions_test.go`, '\t\t\t"cli/app.go":             25,'],
      [`${RUNNER_RULES}/arch_test.go`, '\t"modernc.org/sqlite": {"host/adapters/store"},'],
      [`${RUNNER_RULES}/arch_test.go`, 'var contracts = []string{"sessions/a", "sessions/b"}'],
      [`${RUNNER_RULES}/sessions_test.go`, 'var readsOfSessions = []string{"Get", "Rename"}'],
    ])
      assert.ok(raisedOnExcuses(path, [line]).includes('exception-in-a-check-is-true'), line);
    for (const [path, line] of [
      ['apps/runner/internal/link/link_test.go', '\tt.Skip("not now")'],
      ['apps/runner/internal/link/link_test.go', '\tt.Skipf("not now: %v", err)'],
      ['apps/runner/internal/link/link_test.go', '\tt.SkipNow()'],
      ['apps/runner/internal/layout/paths.go', '\t// #nosec G304 -- a path of our own'],
      ['apps/api/src/users/profile.http.controller.ts', "  @NoPolicy('their own profile')"],
      ['apps/api/src/hosts/__tests__/host.spec.ts', "it.skip('pairs a host', () => {"],
      ['apps/api/src/hosts/__tests__/host.spec.ts', "it.skipIf(true)('pairs a host', () => {"],
    ])
      assert.deepEqual(raisedOnExcuses(path, [line]), ['excuse-is-true'], line);
  });

  it('ask nothing about the other lines of a check, nor about an entry that is taken out', () => {
    const SPECS = 'apps/api/src/__tests__';
    for (const [path, line] of [
      [`${SPECS}/route-auth-coverage.spec.ts`, "        'this.assertions.verifyLater(bearer);',"],
      [`${SPECS}/route-scope-coverage.spec.ts`, '  const catalog = new Set<string>('],
      [`${SPECS}/route-scope-coverage.spec.ts`, "      'a.http.controller.ts': controller("],
      [`${SPECS}/event-listener-retry.spec.ts`, "    { 'Mailer.handle:HostPaired': accepted },"],
      [`${SPECS}/access-log-redaction.spec.ts`, '          /:(\\w+)/g,'],
      [`${SPECS}/schema-rules.ts`, "    rule: 'dates every row with createdAt',"],
      ['scripts/checks/repo/comments.mjs', "      encoding: 'utf8',"],
      ['scripts/checks/api/structure.mjs', ' * An entry of `LEDGER` has its reason beside it.'],
      ['scripts/checks/repo/dependency-map.json', '    "agents-sdk": [],'],
    ])
      assert.deepEqual(raisedOnExcuses(path, [line]), [], line);
    const entry = "  'GET /v1/hosts': 'anyone may list them',";
    assert.deepEqual(raisedOnExcuses(`${SPECS}/route-auth-coverage.spec.ts`, [], [entry]), []);
  });

  // Regression: a fix took a rule out of a linter's settings, or made one a warning, and nobody read it.
  it('ask about each line that the settings of a linter gain or lose, and about no comment there', () => {
    const IMPORT_RULES = 'apps/api/.dependency-cruiser.cjs';
    const ASKED = ['linter-asks-as-much-as-before'];
    for (const [path, line] of [
      [IMPORT_RULES, "          '^src/hosts/domain/host\\.entity\\.ts$',"],
      [IMPORT_RULES, "          '^src/hosts/', // it is old"],
      [IMPORT_RULES, "      from: { path: '^src/', pathNot: TESTS },"],
      ['packages/frontend/web/.dependency-cruiser.cjs', "    'stats',"],
      ['packages/tsconfig/depcruise/frontend-kit.cjs', "        severity: 'warn',"],
      ['biome.json', '        "noUnusedImports": "error",'],
      ['knip.json', '      "ignoreDependencies": ["tailwindcss"]'],
      ['knip.backend.json', '  "ignore": ["packages/backend/cache/src/lock.ts"]'],
      ['.golangci.yml', '        - G404'],
      ['packages/frontend/design-system/web/oxlint.design.json', '    "no-raw-color": "off"'],
      ['packages/frontend/design-system/mobile/oxlint.design.json', '    "no-raw-color": "off"'],
      ['scripts/practices/database/read-per-row.mjs', 'const READS = /^(find|get)/;'],
      ['scripts/practices/support/statements.mjs', '  /^(find|get)/,'],
      [
        'scripts/checks/frontend/structure/react-effects.mjs',
        "const HOMES = ['packages/frontend/web/src/hooks.ts'];",
      ],
      [
        'scripts/checks/frontend/structure/module-layout.mjs',
        '  if (SHARED.includes(group)) return null;',
      ],
      [
        'scripts/checks/frontend/structure/app-components.mjs',
        "  if (kind === 'panels') return true;",
      ],
      [
        'scripts/checks/frontend/structure/declared-units.mjs',
        "const PURE_KINDS = ['lib', 'model'];",
      ],
    ]) {
      assert.deepEqual(raisedOnExcuses(path, [line]), ASKED, `${path} gains ${line}`);
      assert.deepEqual(raisedOnExcuses(path, [], [line]), ASKED, `${path} loses ${line}`);
    }
    for (const [path, line] of [
      [IMPORT_RULES, ' * A `pathNot` that names a file has its reason beside it.'],
      [IMPORT_RULES, '      // TypeORM is loaded by the entities alone.'],
      ['.golangci.yml', '        # A future use is a conscious choice.'],
      ['biome.json', ''],
      ['scripts/practices/database/read-per-row.mjs', '// A read by a list of ids is one read.'],
      [
        'scripts/practices/database/read-per-row.test.mjs',
        "  it('finds a read in a loop', () => {",
      ],
    ])
      assert.deepEqual(raisedOnExcuses(path, [line], [line]), [], line);
  });

  // Such a line quiets `structure.mjs` of the API in the one and `list-reads.mjs` in the other, true or not.
  it('ask of a list whether it is bounded, where the comment that says so is all that is added', () => {
    for (const path of [
      'apps/api/src/hosts/queries/find-hosts/find-hosts.http.controller.ts',
      'packages/frontend/consumer/src/modules/hosts/hosts.repository.ts',
    ]) {
      const asked = raised(path, ['  // Bounded: three are named']);
      assert.ok(asked.includes('row-past-the-last-is-reached'), path);
    }
  });

  // Regression: a dialog and a pane with an action were added to a screen that had its spec,
  // and nobody asked for the steps that use them.
  it('ask for an end-to-end spec of a new part of a screen as of a new one', () => {
    const asksForOne = (path, line) =>
      raised(`apps/web/src/${path}`, [line]).includes('screen-has-a-spec-that-uses-it');
    const added = {
      'routes/_authenticated/bots.tsx': "export const Route = createFileRoute('/bots')({",
      'bots/screens/bots.tsx': 'export function BotsScreen() {',
      'bots/screens/bot-chat/bot-goal/bot-goal.tsx': 'export function BotGoal() {',
      'bots/dialogs/pause-bot.tsx': 'export function PauseBotDialog() {',
      'bots/tables/goals-table/goals-table.tsx': 'export function GoalsTable() {',
    };
    for (const [path, line] of Object.entries(added)) assert.ok(asksForOne(path, line), path);
    const pane = 'bots/screens/bot-chat/bot-goal/bot-goal.tsx';
    assert.ok(!asksForOne(pane, '  <Button onClick={pause}>'));
    assert.ok(!asksForOne(pane, 'function GoalRow() {'));
  });
});
