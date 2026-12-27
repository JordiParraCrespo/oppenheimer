/**
 * The second look of the review step: when it is asked for, and what its brief
 * shows of what was added after the review. That it shows none of the work of
 * others is in `practice-review.merges.test.mjs`.
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  ASKED,
  CLAIMS,
  checkout,
  code,
  FOUND,
  HOSTS,
  lines,
  run,
} from './practice-review/review-harness.mjs';

describe('the second look', () => {
  const SPEC = 'apps/api/src/hosts/__tests__/host.repository.spec.ts';
  const LONG = 'apps/api/src/hosts/long.ts';
  const LEDGER = 'scripts/practices/old.ledger.json';
  const { root, git, write, commit, review, written, brief } = checkout({
    ...ASKED,
    'scripts/practices/questions/architecture.json': JSON.stringify([
      {
        id: 'port-holds-one-job',
        rule: 'rules/ports.md#One job',
        paths: ['apps/**/*.port.ts'],
        ask: 'Do its callers want it for one reason?',
      },
    ]),
    'scripts/practices/questions/change.json': JSON.stringify([
      {
        id: 'excuse-is-true',
        rule: 'rules/checks.md#Excuses',
        paths: ['apps/**/*.ts', 'scripts/**/*.json'],
        adds: 'allow\\(',
        inComments: true,
        ask: 'Is each excuse true?',
      },
      {
        id: 'exception-in-a-check-is-true',
        rule: 'rules/checks.md#Excuses',
        paths: ['scripts/*.mjs'],
        adds: 'reason:',
        ask: 'Is each exception true?',
      },
      {
        id: 'linter-asks-as-much-as-before',
        rule: 'rules/checks.md#Excuses',
        paths: ['biome.json'],
        adds: 'error',
        orTakesOut: true,
        ask: 'Is each rule still asked?',
      },
    ]),
    'biome.json': '{ "all": {\n  "noVar": "error"\n}, "tests": {\n} }\n',
    'scripts/practices/old.mjs': '',
    [LEDGER]: '{ "a.ts": 2 }',
    [HOSTS]: code(3),
    [LONG]: code(40, 'long'),
    'apps/api/src/hosts/old.ts': 'export const old = 1;\n',
  });
  const again = () => review('--again');
  /** What the reader sees who runs the command of the brief. */
  const theFixes = () => run(/## Since\n\n`([^`]+)` shows it: /.exec(brief('the-fixes'))[1]);

  it('is refused before its author wrote what was found', () => {
    write(HOSTS, code(4));
    review('--task', 'Give a claim back.');
    for (const list of [null, ' \n']) {
      if (list !== null) write(FOUND, list);
      const refused = again();
      assert.equal(refused.status, 2);
      assert.match(refused.said, /Write \.practices\/found\.md, a line for each finding/);
    }
    assert.equal(written().includes('the-fixes.md'), false);
  });

  it('has nothing to read while only a tool wrote something since', () => {
    write(FOUND, '- a claim was lost: put back\n');
    for (const generated of [0, 40]) {
      write('apps/api/src/hosts/hosts.gen.ts', code(generated));
      const { status, said } = again();
      assert.equal(status, 0);
      assert.match(said, /^Nothing that a person wrote has changed since the review/);
    }
    assert.deepEqual(written(), ['api.md', 'found.md']);
  });

  it('shows what is new since, whatever git was told of it, and the same while the author goes on', () => {
    write(FOUND, "- a claim was lost: put back\n- a name is long: left, it is the ticket's\n");
    write('docs/claims.md', 'A claim is given back.\n');
    commit('docs', 'docs');
    write(HOSTS, `${code(4)}export const staged = 1;\n`);
    git('add', HOSTS);
    write(HOSTS, `${code(4)}export const edited = 1;\n`);
    rmSync(join(root, 'apps/api/src/hosts/old.ts'));
    write(`apps/api/src/hosts/[id] "it's" año.ts`, 'export const strange = 1;\n');
    git('init', '-q', 'another');
    write('another/a.ts', 'export const another = 1;\n');
    const status = git('status', '--porcelain');

    const { said } = again();
    assert.match(said, /^4 files and 3 added lines since the review\. Start one fresh agent/);
    assert.ok(
      said.includes(`\nRead ${join(root, '.practices/the-fixes.md')} and do what it says.`),
    );
    assert.equal(git('status', '--porcelain'), status, 'its index is left alone');

    const shown = theFixes();
    assert.deepEqual(shown.match(/^[+-](?![+-]).*/gm), [
      '+export const strange = 1;',
      '+export const edited = 1;',
      '-export const old = 1;',
      '+A claim is given back.',
    ]);
    assert.match(
      brief('the-fixes'),
      /It leaves out 1 file that a tool wrote, with 40 added lines: /,
    );
    write(HOSTS, code(9));
    assert.equal(theFixes(), shown);
    rmSync(join(root, 'another'), { recursive: true });
  });

  it('is read beside what was asked and what its author says was found', () => {
    assert.match(
      brief('the-fixes'),
      /^You did not write this change, .*\n> Give a claim back\.\n/s,
    );
    assert.match(
      brief('the-fixes'),
      /## Found\n\n[^>]*\n> - a claim was lost: put back\n> - a name is long: left, it is the ticket's\n\n## Since/,
    );
  });

  it('names the rules of what is new, each once, and the questions on the architecture it raises', () => {
    assert.match(
      brief('the-fixes'),
      /- Open `apps\/api\/CONTRIBUTING\.md`, `\.agents\/rules\/nestjs-architecture\.md`, `\.agents\/rules\/readable-code\.md`, `\.agents\/rules\/typeorm\.md`\.\n/,
    );
    assert.match(
      brief('the-fixes'),
      /\n3\. Hold it\. What is new raises none of these questions\.\n$/,
    );
    write('apps/api/src/hosts/claims.port.ts', 'export const port = 1;\n');
    again();
    assert.match(
      brief('the-fixes'),
      /\n3\. Hold it\. [^\n]*Report the ones that are broken, and leave the others out:\n\n {3}- `port-holds-one-job`: Do its callers want it for one reason\? \(`rules\/ports\.md`, under "One job"\)\n$/,
    );
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    write('docs/claims.md', 'A claim runs out.\n');
    again();
    assert.match(brief('the-fixes'), /- Open `AGENTS\.md`\.\n/);
    // The port is in the change, and the review has read it.
    assert.match(brief('the-fixes'), /raises none of these questions/);
  });

  const recorded = () => review('--record', 'one claim was lost; fixed');

  // Regression: a hundred lines of a migration or a prompt were recorded unread, as if they were notes.
  it('comes before thirty lines of fixes are recorded, in files of any kind that has to be read', () => {
    write(CLAIMS, code(1));
    review('--task', 'x');
    write(CLAIMS, code(11));
    write('apps/api/src/hosts/database/migrations/1-AddClaims.ts', code(10));
    write('apps/api/src/bots-chat/domain/prompts/claim/system.md', code(9));
    write(SPEC, code(80));
    write('docs/claims.md', code(80));
    assert.match(recorded().said, /^Recorded for /);
    write(CLAIMS, code(12));
    const { status, said } = recorded();
    assert.equal(status, 2);
    assert.match(
      said,
      /30 lines of code .*\.practices\/found\.md, a line for each finding.*--again/,
    );
    assert.match(review('--skip', 'a revert').said, /^Recorded for /);
    assert.equal(recorded().status, 2);
    write(FOUND, '- one claim was lost: put back\n');
    assert.equal(again().status, 0);
    write(CLAIMS, code(70));
    assert.match(recorded().said, /^Recorded for /, 'there is no third look');
  });

  it('is asked for again after a new review, which starts without the old list', () => {
    write(CLAIMS, code(90));
    for (const old of [FOUND, '.practices/the-fixes.md']) write(old, 'of the last review');
    review('--task', 'x');
    assert.doesNotMatch(written().join(' '), /found\.md|the-fixes/);
    write(CLAIMS, code(120));
    assert.match(review('--record', 'fixed').said, /30 lines of code/);
    assert.match(again().said, /Write \.practices\/found\.md/);
  });

  // Regression: a formatter that ran after the review, and a service that was put back, were eighty unread lines.
  it('does not wait for what was read in another layout, nor for what main has', () => {
    git('checkout', '-q', '-f', '-b', 'laid-out', 'main');
    git('clean', '-fdq', 'apps');
    rmSync(join(root, LONG));
    write(
      CLAIMS,
      lines(40, (i) => `export const n${i}=${i}`),
    );
    review('--task', 'x');
    write(CLAIMS, code(40));
    for (const indent of ['  ', '']) {
      write(LONG, code(40, 'long').replaceAll('export', `${indent}export`));
      assert.match(recorded().said, /^Recorded for /);
    }
  });

  // Regression: beside one new line, forty in other quotes were unread, and so were forty inside a new `if`.
  it('does not wait for a line that was there in another layout, whatever is new beside it', () => {
    const EXCUSE = '// allow(clock-in-domain): a small thing\n';
    write(CLAIMS, `${EXCUSE}${lines(44, (i) => `export const n${i} = ["${i}", \`n\`]`)}`);
    review('--task', 'x');
    const laidOut = `  ${EXCUSE}${lines(44, (i) => `  export const n${i} = ['${i}', 'n',];`)}`;
    for (const [more, said] of [
      [code(27, 'more'), /^Recorded for /],
      [code(28, 'more'), /has read 30 lines of code /],
      [laidOut.split('\n').slice(-29).join('\n'), /has read 30 lines of code /],
      [EXCUSE, /has read the new excuse in /],
    ]) {
      write(CLAIMS, `if (isOn) {\n${laidOut}}\n${more}`);
      assert.match(recorded().said, said);
    }
  });

  // Regression: a fix took out what `main` had, however much it was, and nobody was asked to read that.
  it('comes before thirty lines that main has are taken out, or written anew, and not before the own ones are', () => {
    const EARLIER = 'apps/api/src/hosts/earlier.ts';
    write(EARLIER, code(60));
    commit('earlier', 'apps');
    write(CLAIMS, code(100));
    review('--task', 'x', '--base', 'HEAD');
    rmSync(join(root, EARLIER));
    write(CLAIMS, code(30));
    const kept = code(40, 'long').split(/(?<=\n)/);
    for (const [count, anew, said] of [
      [29, code(29, 'anew'), /^Recorded for /],
      [30, '', /has read 30 lines of code that changed after the review\./],
      [30, code(30, 'anew'), /has read 30 lines of code that changed after the review\./],
    ]) {
      write(LONG, `${anew}${kept.slice(count).join('')}`);
      assert.match(recorded().said, said);
    }
    write(FOUND, '- one: taken out\n');
    again();
    assert.match(recorded().said, /^Recorded for /);
    git('checkout', '-q', '--', LONG);
  });

  // Regression: `--record` waited for a second look at it, and `--again` found nothing to read.
  it('does not wait for what the reviewers had read, once it is back, nor for what a tool wrote', () => {
    const CLOCK = 'apps/api/src/hosts/clock.ts';
    const EXCUSED = `// allow(clock-in-domain): a small thing\n${code(80, 'at')}`;
    write(CLAIMS, code(40));
    write(CLOCK, EXCUSED);
    review('--task', 'x');
    write(FOUND, '- one: fixed\n');
    rmSync(join(root, CLOCK));
    assert.equal(again().status, 0);
    write(CLOCK, EXCUSED);
    write('apps/api/src/hosts/claims.gen.ts', EXCUSED);
    assert.match(recorded().said, /^Recorded for /);
  });

  // Regression: a reviewer reads each new excuse, and nobody read the one that a fix of two lines had.
  it('comes before a new excuse is recorded, however small its fix, and asks whether it is true', () => {
    const excused = `${code(40)}// allow(clock-in-domain): a small thing\nexport const at = new Date();\n`;
    write(CLAIMS, code(40));
    review('--task', 'x');
    const EXCUSE = 'excuse-is-true`: Is each excuse true?';
    const EXCEPTION = 'exception-in-a-check-is-true`: Is each exception true?';
    const SETTING = 'linter-asks-as-much-as-before`: Is each rule still asked?';
    for (const [path, text, asked] of [
      [CLAIMS, excused, EXCUSE],
      [LEDGER, '{ "a.ts": 3 }', EXCUSE],
      ['scripts/check-hosts.mjs', "reason: 'it is old',\n", EXCEPTION],
      ['biome.json', '{ "all": {\n}, "tests": {\n  "noVar": "error"\n} }\n', SETTING],
      ['biome.json', '{}\n', SETTING],
    ]) {
      write(path, text);
      write(FOUND, '- one: fixed\n');
      const { status, said } = recorded();
      assert.equal(status, 2);
      assert.ok(said.includes(`nobody but you has read the new excuse in \`${path}\` that `), said);
      assert.match(said, / --again\n$/);
      again();
      assert.ok(brief('the-fixes').includes(`   - \`${asked} (`), asked);
      assert.match(recorded().said, /^Recorded for /);
    }
    write(LEDGER, '{ "a.ts": 1 }');
    again();
    write(LEDGER, '{ "a.ts": 2 }');
    assert.match(recorded().said, /^Recorded for /, 'it allows what main does');
  });

  // Regression: a layer that was rebased once the one below was merged had "a new excuse" in main's own ledger.
  it('is not asked for in a ledger that allows what main does, whatever did not fit on the way', () => {
    git('checkout', '-q', '-f', '-b', 'lower', 'main');
    write(LEDGER, '{ "a.ts": 1 }');
    commit('lower', 'scripts');
    git('checkout', '-q', '-b', 'upper');
    write(CLAIMS, code(40));
    commit('upper', 'apps');
    review('--task', 'x', '--base', 'lower');
    git('checkout', '-q', 'main');
    write(LEDGER, '{}');
    commit('lower, and what came after it', 'scripts');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'upper');
    git('rebase', '-q', '--onto', 'main', 'lower');
    assert.match(recorded().said, /^Recorded for /);
    write(LEDGER, '{ "a.ts": 1 }');
    assert.match(recorded().said, /has read the new excuse in /);
    git('checkout', '-q', '--', LEDGER);
  });

  it('is read beside the whole change, also of a commit that main has', () => {
    const sizeIn = (text) =>
      /shows the change: (\d+) files? and (\d+) added/.exec(text).slice(1).map(Number);
    git('checkout', '-q', '-f', 'main');
    git('clean', '-fdq', 'apps');
    write('apps/web/src/on-main.ts', code(2));
    commit('on main', 'apps');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', '--detach');
    review('--task', 'x', '--base', 'HEAD~1');
    const [files, added] = sizeIn(brief());
    write(FOUND, '- one: fixed\n');
    write('docs/claims.md', 'A claim runs out.\n');
    again();
    assert.deepEqual(sizeIn(brief('the-fixes')), [files + 1, added + 1]);
  });

  it('takes neither a task nor a base, which it has from the review', () => {
    for (const option of ['--task', '--base']) {
      const { status, said } = review('--again', option, 'main');
      assert.equal(status, 2);
      assert.match(said, /it takes neither\. Write what was asked since in \.practices\/found\.md/);
    }
  });
});
