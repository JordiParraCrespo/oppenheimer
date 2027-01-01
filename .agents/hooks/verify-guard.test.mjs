// The verification guard's policy (`verification.mjs`): which paths need the
// local stack and which (anything agentic) the evals, which changes raise a
// reviewer's question or have to be read without one, when each applies, and
// what answers it. The hook runs as Claude Code runs it, on a throwaway
// repository with an `origin/main`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs, {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { allowsMore, changeSince, treeOf } from './change-since.mjs';
import {
  CHECKS,
  leftToTheAuthor,
  matcher,
  owed,
  raisedBy,
  record,
} from './verification.mjs';
import { branchChange } from './visual-change.mjs';

const HOOK = fileURLToPath(new URL('./verify-guard.mjs', import.meta.url));

describe('what each check covers', () => {
  const stack = matcher(CHECKS.stack);
  const agentic = matcher(CHECKS.evals);
  for (const path of [
    'apps/api/src/hosts/hosts.module.ts',
    'packages/shared/src/link/protocol.ts',
    'packages/backend/queue/src/index.ts',
    'apps/runner/internal/link/link.go',
    'packages/go/ws/conn.go',
    'apps/web/src/sessions/list/list.tsx',
  ])
    it(`runs ${path} on the stack`, () => assert.equal(stack(path), true));
  for (const path of [
    'apps/api/src/hosts/__tests__/hosts.spec.ts',
    'apps/runner/internal/link/link_test.go',
    'apps/runner/README.md',
    'AGENTS.md',
    '.agents/skills/local-stack/SKILL.md',
  ])
    it(`does not ask the stack for ${path}`, () => assert.equal(stack(path), false));
  for (const path of [
    'apps/api/src/bots-chat/domain/prompts/core/system.md',
    'apps/api/src/sessions/domain/prompts/system/title.md',
    'apps/api/src/sessions/modules/naming/domain/prompts/system/title.md',
    'apps/api/src/sessions/domain/naming/session-name.policy.ts',
    'apps/api/src/sessions/modules/naming/application/session-naming.resolver.ts',
    'apps/api/src/voice/application/polish/voice-polish.resolver.ts',
    'apps/api/src/voice/modules/polish/application/voice-polish.resolver.ts',
    'apps/api/src/voice/modules/polish/infrastructure/polish-llm.adapter.ts',
    'packages/backend/llm/src/llm.service.ts',
    'packages/shared/src/guide/guide-pages.gen.ts',
    'apps/api/src/bots-chat/application/skills/bot-skill-tools.factory.ts',
    'apps/api/src/bots/domain/creation/bot-naming.policy.ts',
    'apps/api/src/bots/modules/creation/domain/bot-naming.policy.ts',
    'packages/backend/agents/src/claude/claude-tool-server.ts',
    'packages/agents-sdk/src/models/anthropic-messages.provider.ts',
  ])
    it(`evals ${path}`, () => assert.equal(agentic(path), true));
  for (const path of [
    'apps/api/src/bots-chat/__tests__/bot-memory.policy.spec.ts',
    'apps/api/src/bots/commands/create-bot/create-bot.service.ts',
    'apps/api/src/sessions/sessions.module.ts',
    'apps/api/src/voice/infrastructure/stt.adapter.ts',
  ])
    it(`does not ask an eval for ${path}`, () => assert.equal(agentic(path), false));
});

describe('the questions a change raises', () => {
  const REPOSITORY = 'apps/api/src/hosts/database/host.repository.ts';
  const SPEC = 'apps/api/src/hosts/__tests__/host.repository.spec.ts';
  const question = { id: 'reads-agree', paths: ['apps/api/src/**/!(*.spec).ts'] };
  const raised = (asked, gained, lost = {}) =>
    raisedBy(
      {
        paths: Object.keys({ ...gained, ...lost }),
        added: (path) => gained[path] ?? [],
        removed: (path) => lost[path] ?? [],
      },
      [asked],
    ).map(({ files }) => files);

  it('are those about a file it changes', () => {
    assert.deepEqual(raised(question, { [REPOSITORY]: [], [SPEC]: [] }), [[REPOSITORY]]);
    assert.deepEqual(raised(question, { [SPEC]: [] }), []);
  });

  it('are only those whose line is added, in a file they are about', () => {
    const reads = { ...question, adds: '\\bWHERE\\b' };
    assert.deepEqual(raised(reads, { [REPOSITORY]: ['SELECT 1', 'WHERE a'] }), [[REPOSITORY]]);
    assert.deepEqual(raised(reads, { [REPOSITORY]: ['SELECT 1'], [SPEC]: ['WHERE a'] }), []);
  });

  it('are those with a list of patterns, one of which the line matches', () => {
    const reads = { ...question, adds: ['\\bWHERE\\b', '\\.find\\('] };
    for (const line of ['WHERE a', 'hosts.find(id)']) {
      assert.deepEqual(raised(reads, { [REPOSITORY]: [line] }), [[REPOSITORY]], line);
    }
    assert.deepEqual(raised(reads, { [REPOSITORY]: ['hosts.save(host)'] }), []);
  });

  // Regression: a sentence with "if" in it asked for the spec of a branch that nobody wrote.
  it('are not raised by a line that is only a comment, unless they ask about comments', () => {
    const reads = { ...question, adds: 'WHERE', takesOut: true };
    for (const line of ['// WHERE a', '  * WHERE a', '/** WHERE a */', '  {/* WHERE a */}']) {
      assert.deepEqual(raised(reads, { [REPOSITORY]: [line] }), [], line);
      assert.deepEqual(raised(reads, {}, { [REPOSITORY]: [line] }), [], line);
      const commented = { ...reads, inComments: true };
      assert.deepEqual(raised(commented, { [REPOSITORY]: [line] }), [[REPOSITORY]], line);
    }
    assert.deepEqual(raised(reads, {}, { [REPOSITORY]: ['WHERE a // b'] }), [[REPOSITORY]]);
  });

  // Regression: no question on the API was raised by a line that goes. One that says from which state a
  // row may change was taken out of its statement, and nobody was asked about it.
  it('are those whose line goes, by patterns of their own or by the ones for a line that is new', () => {
    const lost = { ...question, takesOut: ['\\bWHERE\\b', '\\bLIMIT\\b'] };
    assert.deepEqual(raised(lost, {}, { [REPOSITORY]: ['LIMIT 1'] }), [[REPOSITORY]]);
    assert.deepEqual(raised(lost, {}, { [REPOSITORY]: ['SELECT 1'], [SPEC]: ['LIMIT 1'] }), []);
    assert.deepEqual(raised(lost, { [REPOSITORY]: ['LIMIT 1'] }), []);
    const both = { ...question, adds: 'INSERT', takesOut: 'LIMIT' };
    assert.deepEqual(raised(both, { [REPOSITORY]: ['INSERT'] }), [[REPOSITORY]]);
    assert.deepEqual(raised(both, {}, { [REPOSITORY]: ['INSERT'] }), []);
    assert.deepEqual(raised({ ...both, takesOut: true }, {}, { [REPOSITORY]: ['INSERT'] }), [
      [REPOSITORY],
    ]);
  });

  // Regression: a count raised from 1 to 99 raised nothing, because no `adds` matches a number.
  it('are those about a ledger or a budget that lets more through, and not one that lets less', () => {
    const LEDGER = 'scripts/practices/code/cast.ledger.json';
    const excuse = { id: 'excuse-is-true', paths: ['scripts/**/*.json'], adds: 'allow\\(' };
    const about = (isLoosened) =>
      raisedBy({ paths: [LEDGER], added: () => ['"a.ts": 1'], isLoosened: () => isLoosened }, [
        excuse,
      ]);
    assert.equal(about(true).length, 1);
    assert.equal(about(false).length, 0);
  });
});

describe('what has to be read, asked about or not', () => {
  const left = (path, raised = []) => leftToTheAuthor({ paths: [path] }, raised).length > 0;

  // Regression: each of these was pushed with nobody asked to read it.
  for (const path of [
    '.agents/hooks/git-guard.mjs',
    '.github/workflows/ci.yml',
    'apps/web/nginx.conf',
    'apps/web/public/session-preload.js',
    'package.json',
    'scripts/checks/repo/duplication-budget.json',
    'scripts/evals/bot-turn.ts',
    'apps/api/src/bots-chat/domain/prompts/core/system.md',
    'a/file/of/a/kind/nobody.knows',
  ])
    it(`is ${path}`, () => assert.equal(left(path), true));
  for (const path of [
    'AGENTS.md',
    'apps/docs/static/img/hosts.webp',
    'apps/api/src/hosts/host.spec-support.ts',
    'apps/runner/internal/link/testdata/hello.json',
    'apps/web-showcase/src/previews/button.tsx',
    'e2e/tests/hosts.ts',
    'pnpm-lock.yaml',
    'product/brief.html',
    'scripts/evals/query-keys/cases/one/a.ts',
    'scripts/practices/code/cast.ledger.json',
  ])
    it(`is not ${path}`, () => assert.equal(left(path), false));

  it('is left to the author only where no question is about it', () => {
    assert.equal(left('package.json', [{ files: ['package.json'] }]), false);
    assert.equal(left('package.json', [{ files: ['biome.json'] }]), true);
  });
});

describe('a ledger or a budget', () => {
  const more = (before, now, moves) =>
    allowsMore(JSON.stringify(before), JSON.stringify(now), new Map(moves));

  it('allows more with a higher number or a new one, at any depth', () => {
    assert.equal(more({ 'a.ts': 1 }, { 'a.ts': 2 }), true);
    assert.equal(more({ 'a.ts': 1 }, { 'a.ts': 1, 'b.ts': 1 }), true);
    assert.equal(more({ tests: { max: 2.6 } }, { tests: { max: 2.7 } }), true);
    assert.equal(more({ all: { max: 1 }, tests: { max: 3 } }, { all: { max: 3 } }), true);
    assert.equal(allowsMore(null, '{ "a.ts": 1 }'), true);
  });

  it('does not with a lower one, one that is gone, or one that moved with its file', () => {
    assert.equal(more({ 'a.ts': 2, 'b.ts': 1 }, { 'a.ts': 1 }), false);
    assert.equal(more({ $comment: 'one' }, { $comment: 'two' }), false);
    assert.equal(more({ 'a.ts': 2 }, { 'b.ts': 2 }, [['a.ts', 'b.ts']]), false);
    assert.equal(more({ 'a.ts': 2 }, { 'b.ts': 3 }, [['a.ts', 'b.ts']]), true);
    assert.equal(allowsMore('{ "a.ts": 1 }', null), false);
  });
});

/** A throwaway checkout on a branch cut from `origin/main`, which has these files, and the hook run in it. */
function checkout(onMain = {}) {
  const root = mkdtempSync(join(tmpdir(), 'verify-guard-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  const write = (path, body = 'x') => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  const commit = (path, body) => {
    write(path, body);
    git('add', path);
    git('commit', '-q', '-m', path);
  };
  /** The hook's reason for refusing `git push`, or null when it may run. */
  const push = (env = {}) => {
    const result = spawnSync('node', [HOOK], {
      cwd: root,
      env: { ...process.env, OPPENHEIMER_VERIFY_GUARD: '', CLAUDE_CODE_REMOTE: 'true', ...env },
      input: JSON.stringify({ cwd: root, tool_name: 'Bash', tool_input: { command: 'git push' } }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    if (!result.stdout) return null;
    return JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason;
  };

  git('init', '-q', '-b', 'main');
  commit('README.md');
  // As here: a record is no part of the change that it answers.
  const records = Object.values(CHECKS).map((check) => check.record);
  commit('.gitignore', `${records.join('\n')}\n`);
  // The stack's presence is what turns the guard on.
  commit('scripts/stack/stack.mjs', '');
  for (const [path, body] of Object.entries(onMain)) commit(path, body);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'feature');
  return { root, git, write, commit, push };
}

describe('the tree of a checkout', () => {
  const GUIDE = 'docs/guide.md';
  const { root, git, write } = checkout({ [GUIDE]: 'guide\n' });
  after(() => rmSync(root, { recursive: true, force: true }));
  const inTree = (path) => git('show', `${treeOf(root)}:${path}`);

  // Regression: in one run of six it had the staged text, and a review never saw the edit.
  it('has a file as it is on the disk, edited in the second it was staged in', () => {
    const second = 1_700_000_000;
    const inThatSecond = (path) => utimesSync(join(root, path), second, second);
    // The other time of a file, which nobody can set, would give the edit away.
    git('config', 'core.trustctime', 'false');
    write(GUIDE, 'staged\n');
    inThatSecond(GUIDE);
    git('add', GUIDE);
    write(GUIDE, 'edited\n');
    for (const path of [GUIDE, '.git/index']) inThatSecond(path);
    assert.equal(inTree(GUIDE), 'edited\n');
  });

  // Regression: git refused the new file, and no review could start.
  it('has what is outside the folders of a sparse checkout', () => {
    git('sparse-checkout', 'set', 'scripts');
    write(GUIDE, 'outside\n');
    write('docs/new.md', 'new\n');
    assert.equal(inTree(GUIDE), 'outside\n');
    assert.equal(inTree('docs/new.md'), 'new\n');
  });
});

describe('the lines of a change', () => {
  const [QUOTED, MOVED, DELETED] = ['docs/"a\\b" c.md', 'docs/moved.md', 'docs/deleted.md'];
  const { root, git, write } = checkout({
    [QUOTED]: 'old',
    [MOVED]: 'first\none\ntwo\nthree\nfour\nlast\n',
    [DELETED]: '-- a/x.md\nlast\n',
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  // Regression: an added `++ b/x.md` was read as the next file's name, and one in quotes as none.
  it('are told by file, with those taken out, which wait for a reader like the new ones', () => {
    write(QUOTED, '++ b/x.md\nnew\n');
    git('mv', MOVED, 'docs/after.md');
    write('docs/after.md', 'one\ntwo\nthree\nfour\nend\n');
    rmSync(join(root, DELETED));
    const { paths, added, removed } = changeSince(root, 'HEAD');
    assert.deepEqual(
      paths.map((path) => [path, added(path), removed(path)]),
      [
        [QUOTED, ['++ b/x.md', 'new'], ['old']],
        ['docs/after.md', ['end'], ['first', 'last']],
        [DELETED, [], ['-- a/x.md', 'last']],
      ],
    );
  });
});

describe('the hook', () => {
  const { root, write, commit, push } = checkout();
  after(() => rmSync(root, { recursive: true, force: true }));
  const cloud = (name, entry) => {
    const saved = process.env.CLAUDE_CODE_REMOTE;
    process.env.CLAUDE_CODE_REMOTE = 'true';
    try {
      return record(root, name, entry, { fetch: false });
    } finally {
      process.env.CLAUDE_CODE_REMOTE = saved;
    }
  };

  it('lets a branch that changes nothing that runs push', () => {
    commit('product/notes.md');
    assert.equal(push(), null);
  });

  it('refuses a cloud session’s push of code it has not run on the stack', () => {
    commit('apps/api/src/hosts/hosts.service.ts', 'export const a = 1;\n');
    assert.match(push() ?? '', /local stack.*stack\.mjs verified.*src\/hosts\/hosts\.service\.ts/s);
  });

  it('asks a laptop for no stack', () => {
    assert.equal(push({ CLAUDE_CODE_REMOTE: '' }), null);
  });

  it('lets it push once it was verified, or skipped with a reason', () => {
    cloud('stack', { kind: 'verified', note: 'e2e:api green' });
    assert.equal(push(), null);
  });

  // Regression: a record taken before the last edit to the code still let it through.
  it('asks again after the code changes, not after a comment does', () => {
    write('apps/api/src/hosts/hosts.service.ts', '// why a is one\nexport const a = 1;\n');
    assert.equal(push(), null);
    write('apps/api/src/hosts/hosts.service.ts', 'export const a = 2;\n');
    assert.match(push() ?? '', /local stack/);
    cloud('stack', { kind: 'skip', note: 'a constant nobody reads yet' });
    assert.equal(push(), null);
  });

  it('refuses an agentic change (a bot’s tools) without a green eval, on any machine', () => {
    commit('apps/api/src/bots-chat/application/bot-new-tools.factory.ts', 'export const t = 1;\n');
    for (const env of [{}, { CLAUDE_CODE_REMOTE: '' }])
      assert.match(push(env) ?? '', /by an eval.*pnpm eval:bot-.*bot-new-tools\.factory\.ts/s);
  });

  it('lets it push once an eval passed on it as it is', () => {
    // The tools factory is also code that runs: the cloud asks the stack too.
    cloud('stack', { kind: 'verified', note: 'a bot turn on the stack' });
    record(root, 'evals', { eval: 'bot-skills', args: '--runs 1' }, { fetch: false });
    assert.equal(push(), null);
    write('apps/api/src/bots-chat/application/bot-new-tools.factory.ts', 'export const t = 2;\n');
    assert.match(push({ CLAUDE_CODE_REMOTE: '' }) ?? '', /by an eval/);
  });

  it('stands down when told to', () => {
    assert.equal(push({ OPPENHEIMER_VERIFY_GUARD: 'off' }), null);
  });
});

describe('what the hook says', () => {
  const inHosts = (name) => `apps/api/src/hosts/${name}.ts`;
  const deleted = ['a', 'b', 'c', 'd', 'e', 'f'].map(inHosts);
  const { root, commit, push } = checkout({
    'scripts/review/practice-review.mjs': '',
    ...Object.fromEntries(deleted.map((path) => [path, 'export const old = 1;\n'])),
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  commit(inHosts('hosts.service'), 'export const a = 1;\n');

  // Regression: a second demand came in the middle of a paragraph, behind the names of the files.
  it('begins each demand on a line of its own: what is owed, then how, then the files', () => {
    const [refused, ...demands] = push().split('\n\n');
    assert.match(refused, /^This call pushes the branch from .*\.$/);
    assert.equal(demands.length, 2);
    const owes = (title, how) =>
      new RegExp(
        `^The branch has not been checked ${title} as it is now\\.\\n` +
          `.*${how}.*\\nChanged files: .*$`,
      );
    assert.match(demands[0], owes('on the local stack', 'stack\\.mjs verified'));
    assert.match(demands[1], owes('by a fresh reviewer', 'practice-review\\.mjs --task'));
  });

  // Regression: whoever read it was sent to a test that the branch had deleted.
  it('names the files that are there before the ones that the branch deleted', () => {
    for (const path of deleted) rmSync(join(root, path));
    const named = [inHosts('hosts.service'), ...deleted.slice(0, 5)].join(', ');
    assert.ok(push().includes(`Changed files: ${named} and 1 more.`), push());
  });
});

describe('the hook and the reviewers’ questions', () => {
  const REVIEW = 'scripts/review/practice-review.mjs';
  const LEDGER = 'scripts/practices/tests/faked-by-cast.ledger.json';
  const { root, git, write, commit, push } = checkout({
    'scripts/practices/questions/console.json': JSON.stringify([
      { id: 'one-home', rule: 'a.md#A', paths: ['apps/web/src/**/!(*.spec).ts'], ask: '?' },
      { id: 'names', rule: 'a.md#A', paths: ['apps/**/*.spec.ts'], adds: '\\bit\\(', ask: '?' },
      {
        id: 'excuse-is-true',
        rule: 'a.md#A',
        paths: ['scripts/**/*.json', 'apps/**/*.ts'],
        adds: 'allow|@public',
        inComments: true,
        ask: '?',
      },
    ]),
    'scripts/practices/tests/faked-by-cast.mjs': '',
    [LEDGER]: '{ "src/a.spec.ts": 2, "src/b.spec.ts": 1 }',
    'src/a.spec.ts': 'export const a = {} as Port;\n',
    [REVIEW]: '',
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  const SERVICE = 'apps/web/src/lib/nav.ts';
  const SPEC = 'apps/web/src/lib/nav.spec.ts';
  const GENERATED = 'apps/web/src/lib/nav.gen.ts';
  // On a machine of its own no other check asks about these files.
  const pushFromLaptop = () => push({ CLAUDE_CODE_REMOTE: '' });
  const reviewed = (note) => record(root, 'practices', { kind: 'record', note }, { fetch: false });

  it('ask nothing in a checkout that has no way to answer', () => {
    write(SERVICE, 'export const a = 1;\n');
    rmSync(join(root, REVIEW));
    assert.equal(pushFromLaptop(), null);
    rmSync(join(root, SERVICE));
    write(REVIEW, '');
  });

  it('ask nothing of a change that raises none of them', () => {
    write('product/notes.md');
    write(SPEC, "import { a } from './nav';\n");
    write(GENERATED, 'export const a = 1;\n');
    assert.equal(pushFromLaptop(), null);
    rmSync(join(root, GENERATED));
    write(SPEC, "it('goes home', () => {});\n");
    assert.match(pushFromLaptop() ?? '', /nav\.spec\.ts/);
    rmSync(join(root, SPEC));
  });

  // Regression: the script said "it needs no review" of these, and the hook let them through.
  it('are not needed for a file that has to be read, until its author says it was', () => {
    write('apps/web/nginx.conf', 'script-src unsafe-inline;\n');
    assert.match(pushFromLaptop() ?? '', /practice-review\.mjs --task.*nginx\.conf/s);
    reviewed('read again: the policy lets nothing new through');
    assert.equal(pushFromLaptop(), null);
    write('apps/web/nginx.conf', 'script-src unsafe-eval;\n');
    assert.match(pushFromLaptop() ?? '', /nginx\.conf/);
    rmSync(join(root, 'apps/web/nginx.conf'));
  });

  it('are raised by a ledger that lets more through, not by a lower one or one that went with its file', () => {
    write(LEDGER, '{ "src/a.spec.ts": 1 }');
    assert.equal(pushFromLaptop(), null);
    git('mv', 'src/a.spec.ts', 'src/c.spec.ts');
    write(LEDGER, '{ "src/b.spec.ts": 1, "src/c.spec.ts": 2 }');
    assert.equal(pushFromLaptop(), null);
    write(LEDGER, '{ "src/b.spec.ts": 1, "src/c.spec.ts": 3 }');
    assert.match(pushFromLaptop() ?? '', /faked-by-cast\.ledger\.json/);
    write(LEDGER, '<<<<<<< HEAD\n');
    assert.match(pushFromLaptop() ?? '', /cannot be told: `.*faked-by-cast\.ledger\.json` cannot be read/);
    git('checkout', '-q', 'HEAD', '--', LEDGER);
  });

  it('refuse a change nobody reviewed, on any machine, and say how to have it reviewed', () => {
    commit(SERVICE, 'export const a = 1;\n');
    assert.match(
      pushFromLaptop() ?? '',
      /a fresh reviewer.*practice-review\.mjs --task .*`--base <branch>`.*nav\.ts/s,
    );
    assert.match(push() ?? '', /local stack.*practice-review\.mjs --task/s);
  });

  // Regression: a server went on writing to its log, so each push was refused again and nobody saw why.
  it('name a file that git does not know, to be deleted or ignored when it is no part of the change', () => {
    write(SERVICE, 'export const a = 3;\n');
    assert.match(pushFromLaptop() ?? '', /Changed files: [^ ]*nav\.ts\.(?!.*Not in git yet)/s);
    write('dev.log', 'listening\n');
    assert.match(
      pushFromLaptop() ?? '',
      /nav\.ts, dev\.log\.\nNot in git yet: dev\.log\. Add .* delete or ignore the rest\./,
    );
    rmSync(join(root, 'dev.log'));
    git('checkout', '-q', 'HEAD', '--', SERVICE);
  });

  it('let it through once the review is recorded, and still after an edit to a comment', () => {
    reviewed('nothing broken');
    assert.equal(pushFromLaptop(), null);
    write(SERVICE, '// the first\nexport const a = 1;\n');
    assert.equal(pushFromLaptop(), null);
  });

  // Regression: a check asked for a line to be written otherwise, its author wrote why not above it
  // once the review was recorded, and the push went through with an excuse that nobody had read.
  it('ask again for an excuse that comes after the record, though it is only a comment', () => {
    const excuses = [
      '// allow(one-home): it has two\nexport const a = 1;\n',
      'export const a = 1; // allow(one-home): the other is in Go\n',
      '/**\n * The first.\n * @public for the phone\n */\nexport const a = 1;\n',
    ];
    for (const excused of excuses) {
      write(SERVICE, excused);
      assert.match(pushFromLaptop() ?? '', /has not been checked by a fresh reviewer as it is now/, excused);
      reviewed('and its excuse is true');
      assert.equal(pushFromLaptop(), null, excused);
    }
    // In another layout it is the same one.
    write(SERVICE, '/** The first.\n   * @public for the phone\n   */\nexport const a = 1;\n');
    assert.equal(pushFromLaptop(), null);
    git('checkout', '-q', 'HEAD', '--', SERVICE);
    reviewed('nothing broken');
  });

  // Regression: with the branch above merged in, it was pushed on the review of that one alone.
  it('are not answered by a review of another branch that left something of the change out', () => {
    const recordFor = (onlyOn) =>
      record(root, 'practices', { kind: 'record', onlyOn }, { fetch: false });
    rmSync(join(root, '.practices/reviewed.json'), { force: true });
    recordFor('upper');
    assert.match(pushFromLaptop() ?? '', /has not been checked by a fresh reviewer/);
    recordFor('feature');
    assert.equal(pushFromLaptop(), null);
  });

  // Regression: what to do after a fix stood at the end of the text, and authors had it all reviewed again.
  it('ask again after a fix, and say before anything else that a record is enough then', () => {
    write(SERVICE, 'export const a = 2;\n');
    assert.match(
      pushFromLaptop() ?? '',
      /\nWhere fresh agents have read this branch already.*--record ".*Otherwise.*--task "/,
    );
    reviewed('reviewed before; since then a is 2');
    assert.equal(pushFromLaptop(), null);
  });

  // Regression: beside the record of another branch, briefs that nobody had read counted as a review.
  it('ask for a review on a branch that has only started one, whatever was recorded on the last', () => {
    reviewed('of the last one');
    git('checkout', '-q', '-b', 'next');
    git('update-ref', 'refs/practice-review/next', 'HEAD');
    write(SERVICE, 'export const a = 4;\n');
    assert.match(pushFromLaptop() ?? '', /practice-review\.mjs --task/);
    git('checkout', '-q', 'HEAD', '--', SERVICE);
    git('checkout', '-q', 'feature');
  });

  // Regression: the next branch's record took the place of this one's, and here a push was told that
  // nobody had read it.
  it('stay answered on a branch that one comes back to, once another was recorded', () => {
    reviewed('of this one');
    git('checkout', '-q', '-b', 'beside');
    write(SERVICE, 'export const a = 5;\n');
    reviewed('of the one beside it');
    assert.equal(pushFromLaptop(), null);
    git('checkout', '-q', 'HEAD', '--', SERVICE);
    git('checkout', '-q', 'feature');
    assert.equal(pushFromLaptop(), null);
  });

  // The file would grow with every review. An entry with no branch is from before they said theirs.
  it('forget what this branch recorded for code that it no longer has', () => {
    const file = '.practices/reviewed.json';
    const entries = () => JSON.parse(fs.readFileSync(join(root, file), 'utf8')).entries;
    const notes = () => entries().map(({ note }) => note);
    rmSync(join(root, file), { force: true });
    reviewed('once a is 1');
    write(file, JSON.stringify({ entries: [...entries(), { note: 'long ago', fingerprint: 'a' }] }));
    write(SERVICE, 'export const a = 6;\n');
    reviewed('once a is 6');
    assert.deepEqual(notes(), ['once a is 6']);
    git('checkout', '-q', 'HEAD', '--', SERVICE);
  });
});

describe('the hook and a merge of main', () => {
  const [OURS, THEIRS, BOTH] = ['ours', 'theirs', 'both'].map((name) => `apps/api/src/hosts/${name}.ts`);
  const between = 'one\ntwo\nthree\nfour\n';
  const { root, git, write, commit, push } = checkout({
    'scripts/review/practice-review.mjs': '',
    [BOTH]: between,
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  // Regression: all that it brought in was the branch's until its commit, and whoever had the branch
  // checked before that was asked again after it.
  it('asks for what the branch itself changes, before the merge is committed as after it', () => {
    commit(OURS, 'export const ours = 1;\n');
    commit(BOTH, `${between}ours\n`);
    git('checkout', '-q', 'main');
    commit(THEIRS, 'export const theirs = 1;\n');
    commit(BOTH, `theirs\n${between}`);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'feature');
    git('merge', '-q', '--no-commit', 'main');
    write('apps/api/src/hosts/unknown.ts', 'export const unknown = 1;\n');
    const pushFromLaptop = () => push({ CLAUDE_CODE_REMOTE: '' });
    assert.match(
      pushFromLaptop() ?? '',
      /Changed files: [^ ]*both\.ts, [^ ]*ours\.ts, [^ ]*unknown\.ts\./,
    );
    record(root, 'practices', {}, { fetch: false });
    assert.equal(pushFromLaptop(), null);
    git('commit', '-q', '-m', 'merge');
    assert.equal(pushFromLaptop(), null);
  });
});

describe('the hook in a checkout out of the ordinary', () => {
  const { root, git, write, commit, push } = checkout({ 'scripts/review/practice-review.mjs': '' });
  after(() => rmSync(root, { recursive: true, force: true }));
  const TOOL = 'apps/api/src/bots-chat/application/bot-new-tools.factory.ts';
  const QUESTIONS = 'scripts/practices/questions/api.json';
  commit(TOOL, 'export const t = 1;\n');
  /** Answers the two checks that ask about such a tool on every machine. */
  const answered = () => {
    for (const name of ['evals', 'practices']) record(root, name, {}, { fetch: false });
  };

  // Regression: one unreadable file of questions let every push through, unasked.
  for (const [broken, questions, said] of [
    ['is not JSON', '[{ "id": "names" },]', /questions\/api\.json` cannot be read/],
    ['is in conflict', '<<<<<<< HEAD\n[]\n=======\n', /questions\/api\.json` cannot be read/],
    ['is not a list', '{}', /questions\/api\.json` is not a list/],
    ['has a question about no files', '[{ "id": "names" }]', /names in `.*api\.json` has no `paths`/],
    [
      'has a question that does not compile',
      '[{ "id": "names", "paths": ["**"], "adds": "(" }]',
      /names in `.*api\.json` has a pattern that does not compile/,
    ],
    [
      'has a list with a pattern that does not compile',
      '[{ "id": "names", "paths": ["**"], "adds": ["a", "("] }]',
      /names in `.*api\.json` has a pattern that does not compile/,
    ],
    [
      'has one for a line that goes that does not compile',
      '[{ "id": "names", "paths": ["**"], "takesOut": "(" }]',
      /names in `.*api\.json` has a pattern that does not compile/,
    ],
    [
      'holds the lines that go against nothing',
      '[{ "id": "names", "paths": ["**"], "takesOut": true }]',
      /names in `.*api\.json` has `takesOut: true`, and no `adds` that a line can match/,
    ],
  ])
    it(`refuses when a file of questions ${broken}, and still asks what the other checks ask`, () => {
      write(QUESTIONS, questions);
      const reason = push() ?? '';
      assert.match(reason, /stack\.mjs verified.*pnpm eval:bot-.*fresh reviewer cannot be told/s);
      assert.match(reason, said);
    });

  // Regression: a folder among the changed paths failed the guard, and a guard that fails let the push through.
  it('is not switched off by a link to a folder, nor by a repository inside this one', () => {
    rmSync(join(root, QUESTIONS));
    answered();
    const pushFromLaptop = () => push({ CLAUDE_CODE_REMOTE: '' });
    assert.equal(pushFromLaptop(), null);
    git('init', '-q', 'apps/api/src/bots-chat/inside');
    assert.match(pushFromLaptop() ?? '', /bots-chat\/inside/);
    rmSync(join(root, 'apps/api/src/bots-chat/inside'), { recursive: true });
    const link = join(root, 'apps/api/src/bots-chat/up');
    symlinkSync('../..', link);
    assert.match(pushFromLaptop() ?? '', /bots-chat\/up/);
    answered();
    assert.equal(pushFromLaptop(), null);
    rmSync(link);
    symlinkSync('../../..', link);
    assert.match(pushFromLaptop() ?? '', /bots-chat\/up/);
    rmSync(link);
  });

  // Regression: git quotes such a name, and the quoted one was in no check's paths.
  it('sees a file whatever its name is', () => {
    commit('apps/api/src/hosts/año nuevo.ts', 'export const year = 1;\n');
    assert.match(push() ?? '', /hosts\/año nuevo\.ts/);
  });

  // Regression: with two hunks shown as one the next file's lines were this one's, and a name in quotes had none.
  it('tells which file each new line is in, however the machine’s owner likes a diff', () => {
    const [first, second] = ['apps/api/src/hosts/ñ.ts', 'apps/api/src/hosts/ó.ts'];
    const between = 'one\ntwo\nthree\nfour\n';
    for (const path of [first, second]) commit(path, between);
    write(first, `zero\n${between}five\n`);
    write(second, `${between}six\n`);
    for (const [setting, value] of [
      ['diff.interHunkContext', '10'],
      ['diff.noprefix', 'true'],
      ['diff.mnemonicPrefix', 'true'],
    ]) {
      git('config', setting, value);
      const { added } = changeSince(root, 'HEAD');
      assert.deepEqual([added(first), added(second)], [['zero', 'five'], ['six']], setting);
      git('config', '--unset', setting);
    }
    // Git has it as deleted, and as one that it does not know yet.
    git('rm', '-q', '--cached', second);
    assert.equal(changeSince(root, 'HEAD').added(second).at(-1), 'six');
    git('add', second);
  });

  it('knows a file that was moved by the name it has now', () => {
    git('mv', 'README.md', 'GUIDE.md');
    const { paths } = branchChange(root, { fetch: false });
    assert.deepEqual(
      paths.filter((path) => path.endsWith('.md')),
      ['GUIDE.md'],
    );
  });

  it('takes what was in a folder that is a file now as deleted', () => {
    const folder = 'apps/api/src/bots-chat/skills';
    commit(`${folder}/one.ts`, 'export const one = 1;\n');
    rmSync(join(root, folder), { recursive: true });
    write(folder, 'one');
    answered();
    assert.equal(push({ CLAUDE_CODE_REMOTE: '' }), null);
  });

  /** How often the checks read a file to say what the branch owes. */
  const readsOf = (path) => {
    const read = mock.method(fs, 'readFileSync');
    syncBuiltinESMExports();
    owed(root, { fetch: false });
    read.mock.restore();
    syncBuiltinESMExports();
    return read.mock.calls.filter((call) => call.arguments[0] === join(root, path)).length;
  };

  // Regression: on a branch of 4,000 files each check parsed them all again, and the hook's time ran out.
  it('reads a changed file once for all checks, and not at all while nothing is recorded', () => {
    write(QUESTIONS, '[{ "id": "names", "paths": ["apps/**"] }]');
    for (const name of ['evals', 'practices']) rmSync(join(root, CHECKS[name].record));
    assert.equal(readsOf(TOOL), 0);
    answered();
    assert.equal(readsOf(TOOL), 1);
  });

  // Regression: past a megabyte of names Node drops git's answer, and the push went through.
  it('sees a change of thousands of files', () => {
    const folder = `apps/api/src/bots-chat/${'long'.repeat(50)}`;
    for (let i = 0; i < 5000; i += 1) write(`${folder}/${i}.txt`);
    assert.match(push({ CLAUDE_CODE_REMOTE: '' }) ?? '', /and \d{4} more/);
    rmSync(join(root, folder), { recursive: true });
  });

  it('refuses a checkout that git cannot read, and says why', () => {
    write('.git/index', 'not an index');
    assert.match(push() ?? '', /What it changes cannot be read.*index file/s);
  });
});
