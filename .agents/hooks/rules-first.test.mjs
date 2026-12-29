// The rules-first hook: which documents a change is asked to have opened, how
// it knows that they were, and when it refuses. The last block runs the hook as
// Claude Code does, on a throwaway checkout, and for no event that the settings
// do not start it for. What holds its tables to the repository is in
// `rules-first.tables.test.mjs`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DOCUMENTS, documentsFor, isSmall, printedBy } from './rules-first.mjs';
import { startedFor } from './settings-harness.mjs';

const HOOK = fileURLToPath(new URL('./rules-first.mjs', import.meta.url));

const HANDLER = 'apps/api/src/bots/commands/create-bot/create-bot.command-handler.ts';
const GUIDE = 'apps/api/CONTRIBUTING.md';
const SLICES = '.agents/rules/nestjs-architecture.md';
const READABLE = '.agents/rules/readable-code.md';
/** A file that is asked for one document alone. */
const GO_SPEC = 'apps/runner/internal/sessions/app/start_test.go';
const GO = '.agents/rules/go.md';

describe('what a change is asked for', () => {
  const asked = {
    [HANDLER]: [GUIDE, SLICES, READABLE],
    'apps/api/src/bots/commands/create-bot/create-bot.http.controller.ts': [
      GUIDE,
      '.agents/rules/api-config.md',
      '.agents/rules/scopes-and-credentials.md',
    ],
    'apps/api/src/database/migrations/1790000000000-bots.ts': [
      GUIDE,
      '.agents/rules/database-design.md',
      '.agents/rules/typeorm.md',
    ],
    'apps/api/src/relay/infrastructure/browser-attach.gateway.ts': [
      GUIDE,
      'apps/api/ARCHITECTURE.md',
      '.agents/rules/integrations.md',
    ],
    'apps/api/src/links/application/link-registry.port.ts': [
      GUIDE,
      'apps/api/ARCHITECTURE.md',
      SLICES,
    ],
    'apps/api/src/bots/domain/__tests__/bot.entity.spec.ts': [
      '.agents/rules/testing-backend.md',
      READABLE,
    ],
    'apps/web/src/bots/screens/bots/bot-list.tsx': [
      'apps/web/ARCHITECTURE.md',
      '.agents/rules/frontend-ui.md',
      '.agents/rules/interface-design.md',
    ],
    'apps/web/src/bots/screens/bots/hooks/use-bots.ts': [
      'apps/web/ARCHITECTURE.md',
      '.agents/rules/client-state.md',
      '.agents/rules/frontend-architecture.md',
    ],
    'apps/web/src/bots/dialogs/rename-bot/rename-bot-form.tsx': [
      'apps/web/ARCHITECTURE.md',
      '.agents/rules/forms.md',
      '.agents/rules/frontend-ui.md',
    ],
    'apps/web/src/routes/_authenticated/inbox.tsx': [
      'apps/web/ARCHITECTURE.md',
      '.agents/rules/frontend-architecture.md',
      '.agents/rules/frontend-ui.md',
    ],
    'apps/web/src/bots/__tests__/bot-list.spec.tsx': [
      '.agents/rules/testing-frontend.md',
      READABLE,
    ],
    'packages/frontend/consumer/src/react/__tests__/bots.spec.tsx': [
      '.agents/rules/testing-frontend.md',
      READABLE,
    ],
    'packages/frontend/web/src/desktop/hooks/use-fullscreen.spec.tsx': [
      '.agents/rules/testing-frontend.md',
      READABLE,
    ],
    'apps/web/units.cjs': ['.agents/rules/frontend-architecture.md'],
    'apps/runner/internal/sessions/app/start.go': [
      'apps/runner/ARCHITECTURE.md',
      '.agents/rules/go.md',
    ],
    'apps/runner/internal/link/client.go': [
      'apps/runner/ARCHITECTURE.md',
      'packages/shared/AGENTS.md',
      GO,
    ],
    'apps/runner/internal/daemon/link_sessions.go': [
      'apps/runner/ARCHITECTURE.md',
      'packages/shared/AGENTS.md',
      GO,
    ],
    'apps/runner/internal/sessions/adapters/linkhandler/drive.go': [
      'apps/runner/ARCHITECTURE.md',
      'packages/shared/AGENTS.md',
      GO,
    ],
    'apps/runner/internal/sessions/adapters/terminal/attach.go': [
      'apps/runner/ARCHITECTURE.md',
      'packages/shared/AGENTS.md',
      GO,
    ],
    'apps/runner/internal/direct/direct.go': [
      'apps/runner/ARCHITECTURE.md',
      'packages/shared/AGENTS.md',
      GO,
    ],
    'packages/shared/src/protocol/messages.ts': ['packages/shared/AGENTS.md', READABLE],
    // The console's copy introduces nothing, and the landing page's does nothing else.
    'packages/translations/es/bots.json': ['.agents/rules/interface-design.md'],
    'packages/translations/en/landing.json': ['apps/landing/AGENTS.md'],
    [GO_SPEC]: [GO],
    'apps/cli/src/commands/hosts.ts': ['apps/cli/AGENTS.md', READABLE],
    'apps/mcp/src/tools/hosts.tools.ts': ['apps/mcp/AGENTS.md', READABLE],
    'apps/extension/manifest.config.ts': [
      'apps/extension/AGENTS.md',
      '.agents/rules/client-state.md',
      READABLE,
    ],
    'packages/agents-sdk/src/models/model-registry.ts': [
      'packages/agents-sdk/AGENTS.md',
      READABLE,
    ],
  };
  for (const [file, documents] of Object.entries(asked))
    it(file, () => assert.deepEqual(documentsFor(file), documents));

  it('the rules on forms for a form, a field or an editor in whichever unit has one', () => {
    const unit = 'apps/web/src/bots/screens/bot-settings';
    const asked = (file) => documentsFor(file).includes('.agents/rules/forms.md');
    for (const file of [
      'apps/web/src/bots/forms/connect-slack.tsx',
      `${unit}/bot-persona-form.tsx`,
      `${unit}/bot-form-fields.tsx`,
      `${unit}/bot-name/bot-name-field.tsx`,
      `${unit}/bot-editor/bot-editor.tsx`,
      `${unit}/rename-bot.tsx`,
      `${unit}/hooks/use-bot-persona-form.ts`,
    ])
      assert.ok(asked(file), file);
    assert.ok(!asked(`${unit}/bot-row.tsx`));
  });

  for (const file of [
    'pnpm-lock.yaml',
    '.changeset/quiet-dogs-run.md',
    'product/decisions.md',
    'apps/web/src/routeTree.gen.ts',
    'apps/runner/internal/link/protocol.gen.go',
    'apps/runner/internal/sessions/domain/session_file_vectors_gen_test.go',
    'packages/frontend/api-client/src/generated/core/client.ts',
    'packages/frontend/api-client/src/index.ts',
    'packages/translations/en/index.json',
  ])
    it(`nothing for ${file}`, () => assert.deepEqual(documentsFor(file), []));

  it('a few lines are asked for the rule of their kind of file, and no guide', () => {
    assert.deepEqual(documentsFor(HANDLER, { small: true }), [SLICES]);
  });

  it('a line of copy is asked for nothing', () => {
    assert.deepEqual(documentsFor('packages/translations/en/bots.json', { small: true }), []);
  });

  it('the lines an edit repeats to find its place do not make it a large one', () => {
    const around = (line) => ['a', 'b', 'c', 'd', line, 'e', 'f', 'g', 'h'].join('\n');
    assert.equal(isSmall({ old_string: around('one'), new_string: around('two') }), true);
    assert.equal(isSmall({ old_string: 'a', new_string: 'a\nb\nc\nd\ne' }), false);
    assert.equal(isSmall({ content: 'a\nb\nc\nd\n' }), false);
    const edits = [1, 2, 3, 4].map((line) => ({
      old_string: `${line}`,
      new_string: `new ${line}`,
    }));
    assert.equal(isSmall({ edits }), false);
  });
});

describe('what a shell line prints', () => {
  const prints = {
    'cat .agents/rules/go.md apps/api/CONTRIBUTING.md': [
      '/w/.agents/rules/go.md',
      '/w/apps/api/CONTRIBUTING.md',
    ],
    "cd /other && sed -n '1,80p' AGENTS.md | head -20": ['/other/AGENTS.md'],
    'cat .agents/rules/*.md': ['/w/.agents/rules/*.md'],
    'for f in go forms; do echo $f; cat .agents/rules/$f.md; done': [
      '/w/.agents/rules/go.md',
      '/w/.agents/rules/forms.md',
    ],
    'for f in go forms; do cat ".agents/rules/${f}.md"; done': [
      '/w/.agents/rules/go.md',
      '/w/.agents/rules/forms.md',
    ],
    'for f in go.txt; do cat ".agents/rules/${f%.txt}.md"; done': ['/w/.agents/rules/*.md'],
    'cat "${DOCS:-product}/README.md"': ['/w/*/README.md'],
    'for f in a.md b.md; do cat "$f"; done': ['/w/a.md', '/w/b.md'],
    'cat "$ROOT"/.agents/rules/go.md': ['/w/*/.agents/rules/go.md'],
    'cd "$ROOT" && cat .agents/rules/go.md': ['.agents/rules/go.md'],
    'grep -n Limits .agents/rules/*.md | head -30': [],
    'wc -w AGENTS.md | tail -1': [],
    'git add AGENTS.md': [],
  };
  for (const [line, documents] of Object.entries(prints))
    it(line, () => assert.deepEqual(printedBy(line, '/w'), documents));
});

describe('the hook', () => {
  const work = mkdtempSync(join(tmpdir(), 'rules-first-'));
  after(() => rmSync(work, { recursive: true, force: true }));
  const LINES = 40;
  /** Its last line is among its first ones too, as the end of a fence is in some real ones. */
  const textOf = (document) => {
    const lines = Array.from({ length: LINES }, (_, at) => `Line ${at + 1} of ${document}`);
    return `${lines.with(1, '```').with(-1, '```').join('\n')}\n`;
  };
  const writeDocument = (document, root = work) => {
    mkdirSync(dirname(join(root, document)), { recursive: true });
    writeFileSync(join(root, document), textOf(document));
  };
  for (const document of DOCUMENTS) writeDocument(document);
  /** A Read of the rules on Go, or of a page of them, as `agent().ran` takes it. */
  const read = (startLine, numLines, more) => [
    'Read',
    { file_path: join(work, GO) },
    { type: 'text', file: { startLine, numLines, totalLines: LINES, ...more } },
  ];

  let sessions = 0;
  /** An agent in a session of its own: what it is refused, by the path of each document. */
  function agent({
    records = work,
    switched = '',
    session_id = `session-${++sessions}`,
    ...rest
  } = {}) {
    const run = (event) => {
      const isStarted = startedFor(event).some(({ file }) => HOOK.endsWith(file));
      if (!isStarted) return { status: 0, stdout: '' };
      return spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ session_id, cwd: work, ...rest, ...event }),
        encoding: 'utf8',
        env: { ...process.env, TMPDIR: records, OPPENHEIMER_RULES_FIRST: switched },
      });
    };
    const change = (tool_name, file, input) => {
      const { status, stdout } = run({
        hook_event_name: 'PreToolUse',
        tool_name,
        tool_input: { file_path: join(work, file), ...input },
      });
      assert.equal(status, 0);
      if (stdout === '') return [];
      const { permissionDecision, permissionDecisionReason } =
        JSON.parse(stdout).hookSpecificOutput;
      assert.equal(permissionDecision, 'deny');
      return [...permissionDecisionReason.matchAll(/^- (.+)$/gm)].map(([, path]) =>
        path.slice(work.length + 1),
      );
    };
    const write = (file, content = 'a\nb\nc\nd\ne\n') => change('Write', file, { content });
    const ran = (tool_name, tool_input, tool_response) =>
      run({ hook_event_name: 'PostToolUse', tool_name, tool_input, tool_response });
    const loaded = (file) =>
      run({
        hook_event_name: 'InstructionsLoaded',
        load_reason: 'nested_traversal',
        file_path: join(work, file),
      });
    const started = (source) => run({ hook_event_name: 'SessionStart', source });
    /** What a subagent sends as it begins. */
    const spawned = () => run({ hook_event_name: 'SubagentStart', agent_type: 'fork' });
    /** What Claude Code's own helper sends when it has suggested the next prompt. */
    const suggested = () => run({ hook_event_name: 'SubagentStop', agent_type: '' });
    const prompted = () => {
      const { status, stdout } = run({ hook_event_name: 'UserPromptSubmit', prompt: 'words' });
      assert.deepEqual([status, stdout], [0, ''], 'what it prints goes into the conversation');
    };
    /** What the agent is told when the end of a turn is held. */
    const told = (event) => {
      const { status, stdout } = run({ hook_event_name: 'Stop', ...event });
      assert.equal(status, 0);
      if (stdout === '') return '';
      const { decision, reason } = JSON.parse(stdout);
      assert.equal(decision, 'block');
      return reason;
    };
    /** What the end of a turn is held for: each document, with the files it is for. */
    const stopped = (event) =>
      [...told(event).matchAll(/^- (.+)$/gm)].map(([, line]) => line.slice(work.length + 1));
    const events = { loaded, started, spawned, suggested, prompted, told, stopped };
    return { change, write, ran, ...events, session_id };
  }

  it('refuses a new file once, with the documents to read, and lets the repeat through', () => {
    const { write } = agent();
    assert.deepEqual(write(HANDLER), [GUIDE, SLICES, READABLE]);
    assert.deepEqual(write(HANDLER), []);
  });

  it('asks for one rule before an edit of a few lines, and for no guide', () => {
    assert.deepEqual(agent().write(HANDLER, 'one line'), [SLICES]);
  });

  it('asks only for what was not opened, however it was', () => {
    const { write, ran, loaded } = agent();
    ran('Read', { file_path: join(work, GUIDE) });
    ran('Bash', { command: 'cat .agents/rules/readable-code.md' });
    assert.deepEqual(write(HANDLER), [SLICES]);
    loaded('.claude/rules/typeorm.md');
    assert.deepEqual(write('apps/api/src/bots/database/bot.repository.ts'), [SLICES]);
    loaded('packages/shared/CLAUDE.md');
    assert.deepEqual(write('packages/shared/src/index.ts'), []);
  });

  // Regression: such a path failed every later edit of the session, and a hook that fails asks for
  // nothing.
  it('goes on asking after a file whose name is no glob', () => {
    const { write, ran } = agent();
    ran('Bash', { command: 'cat "notes{1.md" notes}.md' });
    ran('Read', { file_path: join(work, 'notes(1).{md') });
    ran('Read', { file_path: join(work, 'notes}{.md') });
    assert.deepEqual(write(HANDLER), [GUIDE, SLICES, READABLE]);
  });

  it('counts a document read in another checkout of the repository', () => {
    const { write, ran } = agent();
    ran('Read', { file_path: '/elsewhere/.agents/rules/go.md' });
    assert.deepEqual(write(GO_SPEC), []);
  });

  describe('takes a document as opened when it was shown from its first line to its last', () => {
    writeDocument(GO, join(work, 'pruned'));
    const ran = (command, more) => [
      'Bash',
      { command },
      { stdout: execFileSync('bash', ['-c', command], { cwd: work, encoding: 'utf8' }), ...more },
    ];
    const answers = {
      'a Read of all of it': [true, read(1, LINES)],
      'a Read of all of it, and of a part of it later': [true, read(1, LINES), read(1, 5)],
      'a Read with a limit': [false, read(1, 5)],
      'the page a Read stops at by itself': [false, read(1, LINES, { truncatedByTokenCap: true })],
      'that page and the ones after it': [
        true,
        read(1, 20, { truncatedByTokenCap: true }),
        read(21, 10),
        read(31, 10),
      ],
      'its last page alone': [false, read(31, 10)],
      'its pages in another order': [true, read(21, 20), read(1, 20)],
      'its pages but for one between them': [false, read(1, 20), read(31, 10)],
      'a shell line that prints it': [true, ran(`cat ${GO}`)],
      'one that numbers its lines': [true, ran(`cat -n ${GO}`)],
      'one that prints it among others': [true, ran('cat .agents/rules/*.md')],
      'its first lines': [false, ran(`head -5 ${GO}`)],
      'its last lines': [false, ran(`tail -5 ${GO}`)],
      'both, and nothing between them': [false, ran(`head -5 ${GO}; tail -5 ${GO}`)],
      'its pages by the shell': [true, ran(`sed -n 1,20p ${GO}`), ran(`sed -n '21,$p' ${GO}`)],
      'the first lines of every rule file': [false, ran('head -5 .agents/rules/*.md')],
      'output that is too long and went to a file': [
        false,
        ran('cat .agents/rules/*.md', { persistedOutputPath: '/tmp/output.txt' }),
      ],
      'the few that another checkout has': [true, ran('cat pruned/.agents/rules/*.md')],
      'one of a machine that is not this one': [
        true,
        ['Bash', { command: `ssh host cat /elsewhere/${GO}` }, { stdout: 'text' }],
      ],
      'an answer nobody knows how to read': [true, ['Bash', { command: `cat ${GO}` }, 'done']],
    };
    for (const [what, [isOpened, ...calls]] of Object.entries(answers))
      it(`${what}: ${isOpened ? 'yes' : 'no'}`, () => {
        const { write, ran } = agent();
        for (const call of calls) ran(...call);
        assert.deepEqual(write(GO_SPEC), isOpened ? [] : [GO]);
      });
  });

  it('asks again after a compaction, which takes what was read out of the conversation', () => {
    const parent = agent();
    const child = agent({ session_id: parent.session_id, agent_id: 'agent-1' });
    for (const { ran } of [parent, child]) ran('Read', { file_path: join(work, GO) });
    parent.started('compact');
    assert.deepEqual(parent.write(GO_SPEC), [GO]);
    assert.deepEqual(child.write(GO_SPEC), []);
  });

  it('still knows what was read when a closed session is taken up again', () => {
    const { ran, started, write } = agent();
    ran('Read', { file_path: join(work, GO) });
    started('resume');
    assert.deepEqual(write(GO_SPEC), []);
  });

  it('does not take what the parent read as read by its subagent', () => {
    const parent = agent();
    parent.ran('Read', { file_path: join(work, GO) });
    const child = agent({ session_id: parent.session_id, agent_id: 'agent-1' });
    assert.deepEqual(child.write(GO_SPEC), [GO]);
  });

  it('stops asking for a document after three files', () => {
    const { write } = agent();
    const refused = ['a', 'b', 'c', 'd'].map((name) => write(`scripts/${name}.mjs`).length);
    assert.deepEqual(refused, [1, 1, 1, 0]);
  });

  it('asks only for documents the checkout of the file has', () => {
    const { write } = agent();
    writeDocument(READABLE, join(work, 'older'));
    assert.deepEqual(write(`older/${HANDLER}`), [`older/${READABLE}`]);
  });

  describe('at the end of a turn', () => {
    const SERVICE = 'apps/api/src/bots/bots.service.ts';
    const LINES_THERE = 9;
    const AN_HOUR = 3600;
    const git = (args, env) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: work,
        env: { ...process.env, ...env },
      });
    const put = (file, text, ago = 0) => {
      mkdirSync(dirname(join(work, file)), { recursive: true });
      writeFileSync(join(work, file), text);
      // Left to itself, the clock of a file runs a few milliseconds behind the one the hook reads.
      const at = Date.now() / 1000 - ago;
      utimesSync(join(work, file), at, at);
    };
    /** Writes a file as the shell does, where no hook sees it. */
    const shellWrites = (file, { lines = LINES_THERE, ago } = {}) =>
      put(file, Array.from({ length: lines }, (_, at) => `line ${at + 1}\n`).join(''), ago);
    const commits = (file, { ago = 0 } = {}) => {
      git(['add', file]);
      const at = Math.floor(Date.now() / 1000) - ago;
      git(['commit', '-q', '-m', 'work'], { GIT_COMMITTER_DATE: `${at} +0000` });
    };
    git(['init', '-q', '-b', 'main']);
    shellWrites(SERVICE);
    commits('.');
    git(['tag', 'start']);
    // Somebody else has pushed a commit to the branch, and it is younger than any look here.
    const COLLEAGUE = join(work, 'colleague');
    const THEIRS = 'apps/runner/internal/sessions/app/stop_test.go';
    git(['clone', '-q', '.', COLLEAGUE]);
    shellWrites(join('colleague', THEIRS));
    git(['-C', COLLEAGUE, 'add', THEIRS]);
    git(['-C', COLLEAGUE, 'commit', '-q', '-m', 'theirs'], {
      GIT_COMMITTER_DATE: `${Math.floor(Date.now() / 1000) + AN_HOUR} +0000`,
    });
    const pulls = (...how) => git(['pull', '-q', ...how, COLLEAGUE, 'main']);
    /** Refused for the documents of the file, and then let through. */
    const announces = ({ change }, tool_name, file, input) => {
      change(tool_name, file, input);
      assert.deepEqual(change(tool_name, file, input), []);
    };
    const writes = (session, file, content) => {
      announces(session, 'Write', file, { content });
      put(file, content);
    };
    /** An Edit, and what Claude Code and a formatter then make of the file. */
    const edits = (session, file, edit, formatted = (text) => text) => {
      announces(session, 'Edit', file, edit);
      const { old_string, new_string, replace_all } = edit;
      const replace = replace_all ? 'replaceAll' : 'replace';
      const text = readFileSync(join(work, file), 'utf8');
      put(file, formatted(text[replace](old_string, () => new_string)));
    };
    const A_LINE = { old_string: 'line 5\n', new_string: 'line five\n' };
    const below = (line, ...more) => ({
      old_string: `${line}\n`,
      new_string: `${[line, ...more].join('\n')}\n`,
    });
    /** What the end of a turn says of a task that is still at work in the background. */
    const leftRunning = (type) => ({ background_tasks: [{ type, status: 'running' }] });
    const pullsHalfAMerge = () => pulls('--no-rebase', '--no-ff', '--no-commit');
    // The reflog keeps the second of an entry, and the case before may be in the same one.
    beforeEach(() => rmSync(join(work, '.git/logs'), { recursive: true, force: true }));
    afterEach(() => {
      git(['reset', '-q', '--hard', 'start']);
      git(['clean', '-qfd', 'apps', 'scripts']);
    });

    it('holds it once for the documents of what the shell wrote', () => {
      const { started, stopped } = agent();
      started('startup');
      shellWrites(HANDLER);
      const held = [GUIDE, SLICES, READABLE].map((document) => `${document}, for ${HANDLER}`);
      assert.deepEqual(stopped(), held);
      shellWrites(HANDLER);
      assert.deepEqual(stopped(), []);
    });

    // Regression: after one small edit, the file was left out for the rest of the session.
    const HANDLERS = {
      'a file that it wrote before an edit of a line': (session) => {
        shellWrites(HANDLER);
        edits(session, HANDLER, A_LINE);
      },
      'a file that a Write of one line began': (session) => {
        writes(session, HANDLER, 'one line');
        shellWrites(HANDLER);
      },
      'a file that it wrote after an edit of a line': (session) => {
        shellWrites(HANDLER, { ago: AN_HOUR });
        edits(session, HANDLER, A_LINE);
        shellWrites(HANDLER, { lines: 5 * LINES_THERE });
      },
      'a file that it wrote two turns after such an edit': (session) => {
        shellWrites(HANDLER, { ago: AN_HOUR });
        edits(session, HANDLER, A_LINE);
        for (const _ of [1, 2]) {
          assert.deepEqual(session.stopped(), []);
          session.prompted();
        }
        shellWrites(HANDLER, { lines: 5 * LINES_THERE });
      },
      'a file that it wrote between two such edits': (session) => {
        shellWrites(HANDLER, { ago: AN_HOUR });
        edits(session, HANDLER, A_LINE);
        shellWrites(HANDLER, { lines: 5 * LINES_THERE });
        edits(session, HANDLER, A_LINE);
      },
      'a copy that it made of a file after such an edit': (session) => {
        edits(session, SERVICE, A_LINE);
        put(HANDLER, readFileSync(join(work, SERVICE), 'utf8'));
      },
      'a file that it wrote after such an edit was declined': (session) => {
        shellWrites(HANDLER, { ago: AN_HOUR });
        announces(session, 'Edit', HANDLER, A_LINE);
        shellWrites(HANDLER, { lines: 5 * LINES_THERE });
      },
    };
    for (const [what, happens] of Object.entries(HANDLERS))
      it(`holds it for the documents that the edit was not asked for, in ${what}`, () => {
        const session = agent();
        session.started('startup');
        happens(session);
        const held = [GUIDE, READABLE].map((document) => `${document}, for ${HANDLER}`);
        assert.deepEqual(session.stopped(), held);
      });

    it('holds it for three documents at most, each with the first of its files', () => {
      const { started, stopped } = agent();
      started('startup');
      const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(
        (name) => `apps/api/src/bots/queries/${name}.ts`,
      );
      for (const file of [a, b, c, d, GO_SPEC]) shellWrites(file);
      const files = `${a}, ${b}, ${c} and 1 more`;
      const held = [GUIDE, SLICES, READABLE].map((document) => `${document}, for ${files}`);
      assert.deepEqual(stopped(), held);
      assert.deepEqual(stopped(), [], 'the next turn is about what it writes itself');
    });

    it('closes with a command that prints the documents beyond those three', () => {
      const ROUTE = 'apps/web/src/routes/_authenticated/bots/$botId.tsx';
      const { started, told } = agent();
      started('startup');
      for (const file of [HANDLER, ROUTE, GO_SPEC]) shellWrites(file);
      const [, command] = told().match(/node \.agents\/hooks\/rules-first\.mjs( --for .+)$/);
      assert.equal(command, ` --for '${GO_SPEC}' '${ROUTE}'`);
      const printed = execFileSync('sh', ['-c', `node '${HOOK}'${command}`], { cwd: work });
      const others = [GO, ...documentsFor(ROUTE)];
      assert.deepEqual(String(printed).trim().split('\n'), others);

      shellWrites('apps/cli/src/a.ts');
      assert.doesNotMatch(told(), /--for/, 'the one it asks for is all there is');
    });

    it('holds it for all that a file gained in the turn, committed or not', () => {
      const { started, stopped } = agent();
      started('startup');
      shellWrites(GO_SPEC, { lines: 2 });
      commits(GO_SPEC);
      shellWrites(GO_SPEC, { lines: 4 });
      // One that is gone is no reason to stop looking.
      rmSync(join(work, SERVICE));
      assert.deepEqual(stopped(), [`${GO}, for ${GO_SPEC}`]);
    });

    it('holds it for what was written before a compaction, and not for what was read before it', () => {
      const { started, ran, stopped } = agent();
      started('startup');
      ran('Read', { file_path: join(work, READABLE) });
      shellWrites('scripts/a.mjs');
      shellWrites(GO_SPEC);
      started('compact');
      assert.deepEqual(stopped(), [`${GO}, for ${GO_SPEC}`]);
    });

    // Regression: an edit was asked for a document again after a compaction, and this was not.
    it('holds it for what was written after a compaction, whatever was opened before it', () => {
      const session = agent();
      const { started, ran, stopped } = session;
      started('startup');
      ran('Read', { file_path: join(work, READABLE) });
      writes(session, GO_SPEC, 'a\nb\nc\nd\n');
      shellWrites('scripts/a.mjs');
      started('compact');
      shellWrites('scripts/b.mjs');
      shellWrites(GO_SPEC);
      assert.deepEqual(stopped(), [`${GO}, for ${GO_SPEC}`, `${READABLE}, for scripts/b.mjs`]);
    });

    const lets = {
      'what was written before the session began': () => {
        shellWrites(GO_SPEC);
        commits(GO_SPEC, { ago: AN_HOUR });
        shellWrites(HANDLER, { ago: AN_HOUR });
      },
      'what somebody wrote before the first prompt': ({ prompted }) => {
        shellWrites(GO_SPEC);
        prompted();
      },
      'what somebody wrote between two turns': ({ stopped, prompted }) => {
        stopped();
        shellWrites(GO_SPEC);
        prompted();
      },
      'what somebody wrote beside a server that the turn left running': (session) => {
        session.stopped(leftRunning('shell'));
        shellWrites(GO_SPEC);
        session.prompted();
      },
      'what somebody wrote after the next prompt was suggested to them': (session) => {
        session.stopped();
        session.suggested();
        shellWrites(GO_SPEC);
        session.prompted();
      },
      'what somebody wrote while the session was closed': ({ stopped, started, prompted }) => {
        stopped();
        shellWrites(GO_SPEC);
        started('resume');
        prompted();
      },
      'an old file that was committed in the turn': () => {
        shellWrites(GO_SPEC, { ago: AN_HOUR });
        commits(GO_SPEC);
      },
      'a change of a few lines': () => shellWrites(SERVICE, { lines: LINES_THERE + 3 }),
      'lines that the next commit took back': () => {
        shellWrites(SERVICE, { lines: 5 * LINES_THERE });
        commits(SERVICE);
        shellWrites(SERVICE, { lines: LINES_THERE + 1 });
        commits(SERVICE);
      },
      'a few lines that an amend added to an older commit': () => {
        shellWrites(GO_SPEC);
        commits(GO_SPEC, { ago: AN_HOUR });
        shellWrites(GO_SPEC, { lines: LINES_THERE + 3 });
        git(['commit', '-q', '-a', '--amend', '--no-edit']);
      },
      'a file that only moved': () => {
        git(['mv', SERVICE, join(dirname(SERVICE), 'moved.ts')]);
        commits('apps');
      },
      'an edit of a line that the formatter breaks up': (session) => {
        const long = "const a = ({b, c}) => <D e='f' g={b} h={c} i={b} j={c} />";
        const props = ['e="f"', 'g={b}', 'h={c}', 'i={b}', 'j={c}'];
        const broken = ['const a = ({ b, c }) => (', '<D', ...props, '/>', ');'].join('\n');
        const formatted = (text) => text.replace(long, broken);
        edits(session, SERVICE, below('line 5', long), formatted);
      },
      'edits of a few lines, one after the other': (session) => {
        for (const line of ['line 1', 'line 2', 'line 3'])
          edits(session, SERVICE, below(line, "one.replace(two, '$&')", 'three'));
      },
      'such edits, and imports that are sorted after them': (session) => {
        edits(session, SERVICE, below('line 1', "import b from 'b';", "import a from 'a';"));
        const sorted = (text) =>
          text.replace(/(import b.+\n)(import a.+\n)/, (_, last, first) => first + last);
        edits(session, SERVICE, below('line 9', 'a();', 'b();'), sorted);
      },
      'such edits by two agents in one file': (session) => {
        const child = agent({ session_id: session.session_id, agent_id: 'agent-1' });
        for (const line of ['line 1', 'line 2']) edits(session, SERVICE, below(line, 'one', 'two'));
        edits(child, SERVICE, below('line 3', 'three'));
      },
      'a few lines that Write put in a file, and others after a commit': (session) => {
        writes(session, SERVICE, 'a\nb\nc\n');
        commits(SERVICE);
        writes(session, SERVICE, 'd\ne\nf\n');
      },
      'an edit of a word wherever it stands': (session) =>
        edits(session, SERVICE, { old_string: 'line', new_string: 'row', replace_all: true }),
      'a MultiEdit of a few lines beside older ones': (session) => {
        shellWrites(SERVICE, { lines: 5 * LINES_THERE, ago: AN_HOUR });
        const input = { edits: [A_LINE, { old_string: 'five', new_string: 'cinco' }] };
        announces(session, 'MultiEdit', SERVICE, input);
        put(SERVICE, readFileSync(join(work, SERVICE), 'utf8').replace('line 5\n', 'line cinco\n'));
      },
      'an edit beside lines that nobody has committed since before the session': (session) => {
        shellWrites(SERVICE, { lines: 5 * LINES_THERE, ago: AN_HOUR });
        edits(session, SERVICE, A_LINE);
      },
      'edits of a file that a checkout wrote again as it was': (session) => {
        shellWrites(SERVICE);
        for (const line of ['line 1', 'line 2']) edits(session, SERVICE, below(line, 'one', 'two'));
      },
      'a document that was opened after what it rules was written': ({ ran }) => {
        shellWrites(GO_SPEC);
        ran('Read', { file_path: join(work, GO) });
      },
      'a formatter that comes after a compaction, in what Write wrote before it': (session) => {
        writes(session, HANDLER, 'a(1,\n  2,\n  3,\n  4)\n');
        session.started('compact');
        put(HANDLER, 'a(\n  1,\n  2,\n  3,\n  4,\n);\n');
      },
      'an edit after a compaction, in what was written when all was open': (session) => {
        for (const document of documentsFor(SERVICE))
          session.ran('Read', { file_path: join(work, document) });
        shellWrites(SERVICE, { lines: 5 * LINES_THERE });
        session.started('compact');
        edits(session, SERVICE, A_LINE);
      },
      'a document that a subagent opened': ({ session_id }) => {
        const child = agent({ session_id, agent_id: 'agent-1' });
        child.ran('Read', { file_path: join(work, GO) });
        shellWrites(GO_SPEC);
      },
      'the commit of a colleague that a pull brought': () => pulls('--ff-only'),
      'one that got another message then': () => {
        pulls('--ff-only');
        git(['commit', '-q', '--amend', '-m', 'in other words']);
      },
      'what a merge brings that waits for its commit': pullsHalfAMerge,
      'what a merge brought': () => {
        pullsHalfAMerge();
        git(['commit', '-q', '--no-edit']);
      },
    };
    for (const [what, happens] of Object.entries(lets))
      it(`lets it end for ${what}`, () => {
        const session = agent();
        session.started('startup');
        happens(session);
        assert.deepEqual(session.stopped(), []);
      });

    const holds = {
      'a turn that was interrupted': ({ prompted }) => {
        shellWrites(GO_SPEC);
        prompted();
      },
      'a turn that was interrupted before the session was closed': ({ started, prompted }) => {
        shellWrites(GO_SPEC);
        started('resume');
        prompted();
      },
      'a turn that another hook held, and that an error ended after a tool': (session) => {
        session.stopped();
        session.ran(...read(1, 20));
        shellWrites(GO_SPEC);
        session.prompted();
      },
      'a subagent that goes on after the turn': ({ stopped, prompted }) => {
        stopped(leftRunning('subagent'));
        shellWrites(GO_SPEC);
        prompted();
      },
      'a workflow that goes on after the turn': ({ stopped, prompted }) => {
        stopped(leftRunning('workflow'));
        shellWrites(GO_SPEC);
        prompted();
      },
      'a subagent that a person starts between two turns': ({ stopped, prompted, session_id }) => {
        stopped();
        agent({ session_id, agent_id: 'agent-1' }).spawned();
        shellWrites(GO_SPEC);
        prompted();
      },
      'a turn whose two agents read half of the document each': ({ ran, session_id }) => {
        ran(...read(1, 20));
        agent({ session_id, agent_id: 'agent-1' }).ran(...read(21, 20));
        shellWrites(GO_SPEC);
      },
      'a turn that ended inside a merge': ({ stopped, prompted }) => {
        shellWrites(GO_SPEC);
        commits(GO_SPEC);
        pullsHalfAMerge();
        assert.deepEqual(stopped(), []);
        prompted();
        git(['commit', '-q', '--no-edit']);
      },
      'an amend of an older commit': () => {
        shellWrites('scripts/a.mjs', { ago: AN_HOUR });
        commits('scripts', { ago: AN_HOUR });
        shellWrites(GO_SPEC);
        git(['add', GO_SPEC]);
        git(['commit', '-q', '--amend', '--no-edit']);
      },
    };
    for (const [what, happens] of Object.entries(holds))
      it(`holds it for what the shell wrote in ${what}`, () => {
        const session = agent();
        session.started('startup');
        session.prompted();
        happens(session);
        assert.deepEqual(session.stopped(), [`${GO}, for ${GO_SPEC}`]);
      });

    it('looks from the first event on in a session whose start it did not see', () => {
      const { prompted, stopped } = agent();
      shellWrites(HANDLER);
      prompted();
      shellWrites(GO_SPEC);
      assert.deepEqual(stopped(), [`${GO}, for ${GO_SPEC}`]);
      assert.deepEqual(agent().stopped(), []);
    });

    // A reply from the console arrives as the block of a Stop hook, and so the turn that answers it
    // ends with this flag.
    it('holds a turn that a hook has held before, and lets it end when all was asked for', () => {
      const { started, stopped } = agent();
      started('startup');
      const files = [HANDLER, GO_SPEC, 'apps/cli/src/a.ts', 'apps/web/src/a.tsx'];
      const held = [1, 2, 3, 4].map(() => {
        for (const file of files) shellWrites(file);
        return stopped({ stop_hook_active: true }).map((line) => line.split(', for ')[0]);
      });
      assert.deepEqual(
        held.map((documents) => documents.length),
        [3, 3, 2, 0],
      );
      assert.equal(new Set(held.flat()).size, 8);
    });
  });

  it('lets the edit through when it cannot tell, or is switched off', () => {
    assert.deepEqual(agent({ switched: 'off' }).write(HANDLER), []);
    assert.deepEqual(agent({ session_id: '' }).write(HANDLER), []);
    assert.deepEqual(agent({ records: join(work, 'missing') }).write(HANDLER), []);
    assert.deepEqual(agent().write('../outside/apps/api/src/a.ts'), []);
    const { status, stdout } = spawnSync(process.execPath, [HOOK], {
      input: 'not json',
      encoding: 'utf8',
    });
    assert.deepEqual([status, stdout], [0, '']);
  });

  it('prints the documents for a list of files when asked by hand', () => {
    const { stdout } = spawnSync(process.execPath, [HOOK, '--for', HANDLER, 'scripts/a.mjs'], {
      cwd: work,
      encoding: 'utf8',
    });
    assert.deepEqual(stdout.trim().split('\n'), [GUIDE, SLICES, READABLE]);
  });

  it('says of a path that it has no document for it, a folder among them', () => {
    rmSync(join(work, GO));
    const without = ['README.md', 'apps/api/src', GO_SPEC];
    const paths = ['--for', HANDLER, ...without];
    const { status, stdout, stderr } = spawnSync(process.execPath, [HOOK, ...paths], {
      cwd: work,
      encoding: 'utf8',
    });
    writeDocument(GO);
    assert.deepEqual([status, stdout.trim().split('\n')], [0, [GUIDE, SLICES, READABLE]]);
    const named = stderr.trim().split('\n').map((line) => line.split(':')[0]);
    assert.deepEqual(named, without);
  });

  it('says of a path in no checkout that it is in none, not that it has no document', () => {
    const above = dirname(work);
    const paths = ['--for', HANDLER, join(work, HANDLER)];
    const { status, stdout, stderr } = spawnSync(process.execPath, [HOOK, ...paths], {
      cwd: above,
      encoding: 'utf8',
    });
    assert.equal(status, 2);
    assert.match(stderr, new RegExp(`^${HANDLER}: ${join(above, HANDLER)} is in no checkout\\.`));
    assert.equal(stderr.trim().split('\n').length, 1);
    assert.equal(stdout.trim().split('\n').length, 3, 'the other path has its documents');
  });

  it('says of a path from the root of the checkout that it is asked from a folder below', () => {
    for (const folder of ['scripts/practices', 'apps/api/scripts'])
      mkdirSync(join(work, folder), { recursive: true });
    writeDocument('README.md');
    const ask = (...paths) =>
      spawnSync(process.execPath, [HOOK, '--for', ...paths], {
        cwd: join(work, 'apps/api'),
        encoding: 'utf8',
      });
    const fromHere = HANDLER.replace('apps/api/', '');
    const { status, stdout, stderr } = ask(HANDLER, fromHere);
    assert.equal(status, 2);
    assert.match(
      stderr,
      new RegExp(`^${HANDLER}: this reads as a path from the root.+ Ask again from .+\\.\n$`),
    );
    const itsOwn = [GUIDE, SLICES, READABLE].map((document) => relative('apps/api', document));
    assert.deepEqual(stdout.trim().split('\n'), itsOwn, 'the other path has its documents');

    for (const fromRoot of [`./${HANDLER}`, 'scripts/practices/new.mjs'])
      assert.equal(ask(fromRoot).status, 2, fromRoot);
    const toBeAdded = ['scripts/new.mjs', 'README.md', './README.md'];
    for (const here of [...toBeAdded, join(work, 'apps/api/e2e/new.ts')])
      assert.equal(ask(here).status, 0, here);
  });

  it('refuses a file that is named without `--for`, and does not wait for a payload', () => {
    const { status, stderr } = spawnSync(process.execPath, [HOOK, HANDLER], {
      cwd: work,
      encoding: 'utf8',
    });
    assert.deepEqual([status, stderr.split('\n')[0]], [2, `Unexpected argument '${HANDLER}'`]);
  });
});
