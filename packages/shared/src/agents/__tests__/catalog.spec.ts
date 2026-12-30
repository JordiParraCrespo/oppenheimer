import { describe, expect, it } from 'vitest';
import {
  agentTakesPermission,
  CODING_AGENT_IDS,
  CODING_AGENTS,
  type CodingAgentId,
  clearOf,
  defaultModelFor,
  effortFor,
  effortLevelFor,
  isCodingAgentId,
  SESSION_PERMISSIONS,
  stopOf,
} from '../catalog.js';
import { AGENT_HOST_SETUP } from '../host-setup.js';
import { loginUrlPattern } from '../login.js';

describe('coding agent catalog', () => {
  it('has an entry per id, keyed by it', () => {
    expect(Object.keys(CODING_AGENTS).sort()).toEqual([...CODING_AGENT_IDS].sort());
    for (const id of CODING_AGENT_IDS) {
      expect(CODING_AGENTS[id].id).toBe(id);
    }
  });

  it('names the launch command and the variable that scopes the login', () => {
    expect(CODING_AGENTS['claude-code'].command).toBe('claude');
    expect(CODING_AGENTS['claude-code'].configDirEnv).toBe('CLAUDE_CONFIG_DIR');
    expect(CODING_AGENTS.codex.command).toBe('codex');
    expect(CODING_AGENTS.codex.configDirEnv).toBe('CODEX_HOME');
    expect(CODING_AGENTS.opencode.command).toBe('opencode');
    // Parked: the only variable that moves OpenCode's credentials is the whole
    // XDG data home, which is not a login scoped to one directory.
    expect(CODING_AGENTS.opencode.configDirEnv).toBeUndefined();
    expect(CODING_AGENTS.grok.command).toBe('grok');
    // Moves `~/.grok`, `auth.json` included, and nothing else.
    expect(CODING_AGENTS.grok.configDirEnv).toBe('GROK_HOME');
    expect(CODING_AGENTS.qwen.command).toBe('qwen');
    // Moves `~/.qwen`: settings, `oauth_creds.json` and the conversations.
    expect(CODING_AGENTS.qwen.configDirEnv).toBe('QWEN_HOME');
  });

  it('defaults each agent to its own model, and the terminal to none', () => {
    expect(defaultModelFor('claude-code')).toBe('claude-opus-5-6');
    expect(defaultModelFor('opencode')).toBe('anthropic/claude-opus-5-6');
    expect(defaultModelFor('grok')).toBe('grok-4.6');
    expect(defaultModelFor('shell')).toBeNull();
  });

  it('takes a permission level for a coding agent, and none for the terminal', () => {
    expect(agentTakesPermission('claude-code')).toBe(true);
    expect(agentTakesPermission('opencode')).toBe(true);
    expect(agentTakesPermission('shell')).toBe(false);
  });

  it('empties Qwen Code’s prompt with keys its Rewind dialog does not read', () => {
    // Qwen's restore options move up on `k` whatever the modifiers, so a
    // Ctrl+K in the clear walked them up to "Restore code and conversation";
    // `up`, `k`, `j`, Ctrl+P and Ctrl+N move its lists. An ESC only as Meta+D:
    // a lone one twice opens Rewind.
    const keys = CODING_AGENTS.qwen.input?.clear?.keys ?? '';
    expect(keys).not.toBe('');
    for (const moves of ['\u000b', '\u0010', '\u000e', 'k', 'j']) {
      expect(keys, JSON.stringify(moves)).not.toContain(moves);
    }
    expect(keys.split('\u001bd').join('')).not.toContain('\u001b');
  });

  // What breaks this: Grok answers Escape with "Press Ctrl+c to cancel the
  // turn" and works on, and Hermes, which does nothing on it in a turn.
  it('stops Grok and Hermes with Ctrl+C, and the others with Escape', () => {
    expect(stopOf('grok')).toBe('\u0003');
    expect(stopOf('hermes')).toBe('\u0003');
    for (const agent of ['claude-code', 'codex', 'opencode', 'qwen', 'no-agent']) {
      expect(stopOf(agent), agent).toBe('\u001b');
    }
  });

  // What breaks this: Grok or Claude Code putting back a stopped message, which
  // the next one is then sent joined to.
  it('empties the prompt of the agents that put a stopped message back', () => {
    for (const agent of ['claude-code', 'grok', 'qwen']) {
      expect(clearOf(agent), agent).toBeDefined();
    }
    expect(clearOf('codex')).toBeUndefined();
  });

  it('starts Qwen Code interactive with its task in one word, and reopens it by id once saved', () => {
    // A positional is Qwen's one-shot run, and `--prompt-interactive` with
    // its value as a word of its own reads a task starting with `-` as a flag
    // (`-v` printed the version and exited): the `=` form keeps it a value.
    // `--resume <id>` exits before the first message has been written, so it
    // is the reopen once the runner sees the file, and `--continue`, which
    // opens a fresh TUI, the resume before; Ask is `default`, not Qwen's own
    // `auto`.
    const { prompt, conversation, permission, effort } = CODING_AGENTS.qwen.launch;
    expect(prompt).toEqual(['--prompt-interactive=<prompt>']);
    expect(conversation).toEqual({
      create: ['--session-id', '<conversation>'],
      resume: ['--continue'],
      reopen: ['--resume', '<conversation>'],
    });
    expect(permission?.ask.argv).toEqual(['--approval-mode', 'default']);
    expect(permission?.full.argv).toEqual(['--approval-mode', 'yolo']);
    expect(effort).toBeUndefined();
  });

  it('asks Grok for its levels by their own names, and Ask onto its `default` mode', () => {
    // Pinned so a later `--help` pass cannot slide them: grok refuses a level
    // it does not know at launch, so the level is its own name, verbatim; and
    // Ask is `default`, not Grok's own `auto`, which approves on its own.
    const { effort, permission } = CODING_AGENTS.grok.launch;
    expect(effort?.argv).toEqual(['--reasoning-effort', '<effort>']);
    for (const model of CODING_AGENTS.grok.models) expect(model.effort?.default).toBe('high');
    expect(permission?.ask.argv).toEqual(['--permission-mode', 'default']);
    expect(permission?.full.argv).toEqual(['--permission-mode', 'bypassPermissions']);
  });

  it('gives each model the effort levels and default its own CLI reports', () => {
    const levelsOf = (agent: CodingAgentId, model: string | null) =>
      effortFor(agent, model)?.levels;
    expect(levelsOf('claude-code', null)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(levelsOf('claude-code', 'claude-opus-5-6')).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
    expect(effortFor('claude-code', 'claude-opus-5-6')?.default).toBe('medium');
    expect(effortFor('claude-code', 'claude-opus-5-5')?.default).toBe('medium');
    expect(effortFor('claude-code', 'claude-sonnet-5-6')?.default).toBe('medium');
    expect(effortFor('claude-code', 'claude-fable-5-2')?.default).toBe('high');
    expect(effortFor('claude-code', 'claude-fable-5-1')?.default).toBe('high');
    expect(effortFor('claude-code', 'claude-haiku-4-5')).toBeUndefined();
    expect(effortFor('claude-code', 'claude-haiku-5-5')?.default).toBe('medium');
    // `xhigh` arrived with Opus 4.7: the 4.6 generation stops short of it.
    expect(levelsOf('claude-code', 'claude-opus-4-6')).toEqual(['low', 'medium', 'high', 'max']);
    expect(levelsOf('claude-code', 'claude-sonnet-4-6')).toEqual(['low', 'medium', 'high', 'max']);
    expect(levelsOf('codex', 'gpt-5.6-sol')).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultra',
    ]);
    expect(levelsOf('codex', 'gpt-5.6-luna')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(effortFor('codex', 'gpt-5.6-sol')?.default).toBe('low');
    expect(effortFor('codex', 'gpt-5.6-terra')?.default).toBe('medium');
    expect(levelsOf('codex', null)).toEqual(levelsOf('codex', 'gpt-6.2-sol'));
    expect(effortFor('codex', 'gpt-6.2-sol')?.default).toBe('low');
    expect(levelsOf('codex', 'gpt-6.2-astra')).toContain('ultra');
    expect(levelsOf('codex', 'gpt-6.3-astra')).toContain('ultra');
    expect(effortFor('codex', 'gpt-6.3-astra')?.default).toBe('low');
    expect(effortFor('codex', 'gpt-6.1-sol')?.default).toBe('low');
    expect(effortFor('codex', 'gpt-6-sol')?.default).toBe('medium');
    expect(effortFor('codex', 'gpt-6.1-terra')?.default).toBe('medium');
    expect(levelsOf('codex', 'gpt-6-luna')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    // Haiku 5.5's thinking is a toggle, off unasked, so off is a level of its own.
    expect(levelsOf('opencode', 'anthropic/claude-haiku-5-5')).toEqual([
      'none',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
    expect(effortFor('opencode', 'anthropic/claude-haiku-5-5')?.default).toBe('none');
    expect(effortFor('opencode', 'anthropic/claude-sonnet-5-6')?.default).toBe('medium');
    // A model that left the current list keeps its levels for what was saved on it.
    expect(effortLevelFor('opencode', 'anthropic/claude-fable-5-1', 'xhigh')).toBe('xhigh');
    expect(effortLevelFor('opencode', 'anthropic/claude-sonnet-5-5', 'xhigh')).toBe('xhigh');
    // Each provider's variants, not one list for every model OpenCode reaches.
    expect(levelsOf('opencode', 'xai/grok-4.7')).toEqual(['low', 'medium', 'high', 'xhigh']);
    // Grok's CLI only takes the levels on the model's own menu, so `minimal`
    // and `max` are never offered, and Grok 4.5 stops at `high`.
    expect(levelsOf('grok', 'grok-4.6')).toEqual(['low', 'medium', 'high', 'xhigh']);
    expect(levelsOf('grok', 'grok-4.5')).toEqual(['low', 'medium', 'high']);
    expect(effortLevelFor('grok', 'grok-4.5', 'xhigh')).toBeNull();
    expect(levelsOf('opencode', 'google/gemini-4-argon')).toEqual(['low', 'medium', 'high']);
    // GLM under z.ai's Coding Plan has no `medium`, so one is never sent to it.
    expect(levelsOf('opencode', 'zai-coding-plan/glm-5.3')).toEqual(['low', 'high', 'max']);
    expect(effortLevelFor('opencode', 'zai-coding-plan/glm-5.3', 'medium')).toBeNull();
    expect(levelsOf('opencode', 'alibaba/qwen3.8-max')).toEqual(['low', 'medium', 'xhigh']);
    // A model with no reasoning options has no slider.
    expect(effortFor('opencode', 'moonshotai/kimi-k2.7-code')).toBeUndefined();
    expect(effortFor('shell', null)).toBeUndefined();
    // A model the catalog does not list has levels nobody here knows.
    expect(effortFor('codex', 'gpt-4o')).toBeUndefined();
  });

  it('records only a level the model offers, one rule for every writer', () => {
    expect(effortLevelFor('codex', 'gpt-5.6-sol', 'ultra')).toBe('ultra');
    expect(effortLevelFor('codex', 'gpt-5.6-luna', 'ultra')).toBeNull();
    expect(effortLevelFor('claude-code', 'claude-haiku-4-5', 'high')).toBeNull();
    expect(effortLevelFor('claude-code', 'opus', 'high')).toBeNull();
    expect(effortLevelFor('claude-code', null, 'infinite')).toBeNull();
    expect(effortLevelFor('shell', null, 'high')).toBeNull();
    // An agent this build does not know keeps a name from the union.
    expect(effortLevelFor('newer-agent', 'x', 'high')).toBe('high');
  });

  it('never offers `minimal` to Codex, whose models take none', () => {
    for (const model of CODING_AGENTS.codex.models) {
      expect(model.effort?.levels).not.toContain('minimal');
    }
  });

  it('spells an OpenCode level as the variant of the model it runs', () => {
    const effort = CODING_AGENTS.opencode.launch.effort;
    expect(effort?.argv).toEqual([]);
    expect(effort?.unset).toBe('none');
    // The variant applies only while the agent runs its own configured model,
    // so the model is named again.
    const config = (effort?.env.OPENCODE_CONFIG_CONTENT ?? '')
      .replaceAll('<model>', 'anthropic/claude-opus-5-5')
      .replaceAll('<effort>', 'xhigh');
    expect(JSON.parse(config)).toEqual({
      agent: { build: { model: 'anthropic/claude-opus-5-5', variant: 'xhigh' } },
    });
  });

  it('offers the plain terminal as an entry with nothing to launch', () => {
    const shell = CODING_AGENTS.shell;
    expect(shell.command).toBe('');
    expect(shell.models).toEqual([]);
    expect(shell.launch).toEqual({ taskIsNote: true });
    // A shell prints any URL it is asked to; none of them is a login button.
    expect(shell.loginTargets).toBeUndefined();
  });

  it('is frozen, because every tier reads the same object', () => {
    expect(Object.isFrozen(CODING_AGENTS)).toBe(true);
    expect(Object.isFrozen(CODING_AGENTS.codex)).toBe(true);
  });

  /**
   * The login URL check on the wire is asserted in `src/protocol/__tests__/protocol.spec.ts`
   * ("F3: a login URL on the wire is a vendor login URL"), against
   * `sessionSnapshotSchema` — the field the console actually turns into a button.
   * The tests below cover the pattern itself; that suite covers the enforcement,
   * so an anchored pattern nothing calls cannot pass as protection.
   */
  describe('loginTargets', () => {
    function pattern(id: CodingAgentId): RegExp {
      const targets = CODING_AGENTS[id].loginTargets;
      if (!targets) throw new Error(`${id} has no login targets`);
      return new RegExp(loginUrlPattern(targets));
    }

    it('are hosts, with GitHub the one path constraint', () => {
      for (const id of CODING_AGENT_IDS) {
        for (const target of CODING_AGENTS[id].loginTargets ?? []) {
          // A host is a host: no scheme, no path, no pattern syntax in it.
          expect(target.host, `${id}: ${target.host}`).toMatch(/^[a-z0-9.-]+$/);
          if (target.path) expect(target.host).toBe('github.com');
        }
      }
    });

    it('match the vendor login URLs the CLIs print', () => {
      const claude = pattern('claude-code');
      expect(claude.test('https://claude.ai/oauth/authorize?code=true')).toBe(true);
      expect(claude.test('https://console.anthropic.com/login')).toBe(true);

      const codex = pattern('codex');
      expect(codex.test('https://auth.openai.com/authorize?x=1')).toBe(true);
      expect(codex.test('https://chatgpt.com/codex/login')).toBe(true);

      // OpenCode prints whichever provider's login is picked, its own included.
      const opencode = pattern('opencode');
      expect(opencode.test('https://opencode.ai/auth')).toBe(true);
      expect(opencode.test('https://claude.ai/oauth/authorize?code=true')).toBe(true);
      expect(opencode.test('https://github.com/login/device')).toBe(true);
      expect(opencode.test('https://github.com/login/device?user_code=ABCD')).toBe(true);

      const grok = pattern('grok');
      expect(grok.test('https://accounts.x.ai/sign-in?redirect=grok-build')).toBe(true);
      expect(grok.test('https://auth.x.ai/oauth2/authorize?client_id=x')).toBe(true);

      const hermes = pattern('hermes');
      expect(hermes.test('https://auth.openai.com/oauth/authorize?client_id=x')).toBe(true);
      expect(hermes.test('https://claude.ai/oauth/authorize')).toBe(false);
    });

    it('compare hosts whole, so a lookalike host is not a login URL (F3)', () => {
      for (const id of ['claude-code', 'opencode'] as const) {
        const re = pattern(id);
        expect(re.test('https://claude.ai.attacker.test/oauth')).toBe(false);
        expect(re.test('https://evil.test/?next=https://claude.ai/')).toBe(false);
        expect(re.test('http://claude.ai/oauth')).toBe(false);
      }
      const opencode = pattern('opencode');
      expect(opencode.test('https://opencode.ai.attacker.test/auth')).toBe(false);
      expect(opencode.test('https://github.com/evil')).toBe(false);
      expect(opencode.test('https://github.com/login/devicefoo')).toBe(false);
      const grok = pattern('grok');
      expect(grok.test('https://accounts.x.ai.attacker.test/sign-in')).toBe(false);
      expect(grok.test('https://evil.test/?next=https://accounts.x.ai/')).toBe(false);
    });

    it('do not cross the vendors', () => {
      const claude = pattern('claude-code');
      expect(claude.test('https://auth.openai.com/authorize')).toBe(false);
      expect(claude.test('https://opencode.ai/auth')).toBe(false);
      expect(claude.test('https://github.com/login/device')).toBe(false);
      expect(claude.test('https://accounts.x.ai/sign-in')).toBe(false);
      const grok = pattern('grok');
      expect(grok.test('https://claude.ai/oauth/authorize')).toBe(false);
      expect(grok.test('https://auth.openai.com/authorize')).toBe(false);
    });
  });
});

describe('isCodingAgentId', () => {
  it('accepts catalog ids and rejects anything else', () => {
    expect(isCodingAgentId('claude-code')).toBe(true);
    expect(isCodingAgentId('codex')).toBe(true);
    expect(isCodingAgentId('opencode')).toBe(true);
    expect(isCodingAgentId('grok')).toBe(true);
    expect(isCodingAgentId('shell')).toBe(true);
    expect(isCodingAgentId('cursor')).toBe(false);
    expect(isCodingAgentId('')).toBe(false);
    expect(isCodingAgentId(null)).toBe(false);
    expect(isCodingAgentId(42)).toBe(false);
  });
});

/**
 * The launch mapping is the file's one safety-critical table: `full` is the
 * level that changes somebody's machine unattended, so a permission that
 * silently fell back to another agent's flags, or a level missing from a map,
 * is the bug worth a suite of its own.
 *
 * What is asserted is the *shape and totality* of the mapping, never the exact
 * flags — those were read off each CLI's own `--help` and change when the CLI
 * does, and a test restating them would only assert that this file equals
 * itself.
 */
describe('launch mapping', () => {
  it('maps every permission level, for every agent that has approvals', () => {
    for (const id of CODING_AGENT_IDS) {
      const { permission } = CODING_AGENTS[id].launch;
      // A blank terminal has no approvals, and neither has pi, which runs
      // every tool call by design, nor Hermes, whose approvals are its own
      // config with `--yolo` the only flag; everything else states all three.
      if (id === 'shell' || id === 'pi' || id === 'hermes') {
        expect(permission).toBeUndefined();
        continue;
      }
      expect(permission, `${id} has no permission map`).toBeDefined();
      expect(Object.keys(permission ?? {}).sort()).toEqual([...SESSION_PERMISSIONS].sort());
      for (const level of SESSION_PERMISSIONS) {
        const spelling = permission?.[level];
        // One object per level, argv and env together, so no consumer can
        // read half of it.
        expect(Object.keys(spelling ?? {}).sort(), `${id}/${level}`).toEqual(['argv', 'env']);
      }
    }
  });

  /**
   * A level that is only environment is legal — OpenCode's Ask and Approve for
   * me are `OPENCODE_PERMISSION` and no flag — but this suite does not take the
   * variable as proof the CLI honours it. What it asserts is that such a level
   * is *declared* rather than empty: an empty argv with no env is the CLI's
   * own default, and for OpenCode that default is allow-everything. Whether the
   * runner actually emits the env is `launch_test.go`, and whether OpenCode
   * reads it was checked against opencode 1.18.32's `debug agent build`.
   */
  it('never leaves a level to the CLI’s own default', () => {
    for (const id of CODING_AGENT_IDS) {
      const { permission } = CODING_AGENTS[id].launch;
      if (!permission) continue;
      for (const level of SESSION_PERMISSIONS) {
        const { argv, env } = permission[level];
        expect(
          argv.length + Object.keys(env).length,
          `${id} leaves ${level} to the CLI's default`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('lists each model’s levels once each, with its default among them', () => {
    for (const id of CODING_AGENT_IDS) {
      const { launch, models } = CODING_AGENTS[id];
      for (const model of models) {
        if (!model.effort) continue;
        const { levels, default: fallback } = model.effort;
        expect(new Set(levels).size, `${id}/${model.id} repeats a level`).toBe(levels.length);
        expect(levels, `${id}/${model.id}`).toContain(fallback);
        // A level is only as good as the agent's way of saying it: a flag, or
        // the settings file the model goes in.
        expect(launch.effort ?? launch.modelFile, `${id} has levels but no spelling`).toBeDefined();
      }
    }
  });

  it('never lets an effort set a variable a permission level sets', () => {
    for (const id of CODING_AGENT_IDS) {
      const { effort, permission } = CODING_AGENTS[id].launch;
      if (!effort || !permission) continue;
      for (const level of SESSION_PERMISSIONS) {
        for (const name of Object.keys(effort.env)) {
          expect(
            permission[level].env,
            `${id} ${level} and effort both set ${name}`,
          ).not.toHaveProperty(name);
        }
      }
    }
  });

  it('gives each level its own flags, so no two levels are the same choice', () => {
    for (const id of CODING_AGENT_IDS) {
      const { permission } = CODING_AGENTS[id].launch;
      if (!permission) continue;
      const levels = SESSION_PERMISSIONS.map((level) => JSON.stringify(permission[level]));
      expect(new Set(levels).size, `${id} spells two permission levels the same`).toBe(
        SESSION_PERMISSIONS.length,
      );
    }
  });

  it('substitutes a model rather than concatenating one', () => {
    for (const id of CODING_AGENT_IDS) {
      const { model } = CODING_AGENTS[id].launch;
      if (!model) continue;
      expect(model, `${id} takes a model but names no placeholder`).toContain('<model>');
    }
  });

  it('substitutes the first task rather than concatenating it, and puts it last', () => {
    for (const id of CODING_AGENT_IDS) {
      const { prompt } = CODING_AGENTS[id].launch;
      if (!prompt) continue;
      // The trailing positional is the whole reason this is argv rather than
      // something typed at a running TUI: a placeholder anywhere but the end
      // would put the person's sentence where a flag's value belongs, and every
      // CLI here documents it as the last argument or its trailing flag's value
      // (`--prompt-interactive=<prompt>`, one word, for Qwen Code).
      expect(prompt.at(-1)?.endsWith('<prompt>'), `${id} does not end on the task`).toBe(true);
      expect(prompt.slice(0, -1).join(' '), `${id} names the task twice`).not.toContain('<prompt>');
    }
  });

  it('offers models the agent can be launched with, or none at all', () => {
    for (const id of CODING_AGENT_IDS) {
      const { models, launch } = CODING_AGENTS[id];
      // A model list on an agent that takes no `--model` and has no settings
      // file to put one in is a list nothing can be done with; the reverse — a
      // `--model` with no list yet — is the discovery question still open, and
      // is allowed.
      if (models.length) {
        expect(launch.model ?? launch.modelFile, `${id} lists models it cannot pass`).toBeDefined();
      }
      // At most one default, or the picker has to choose between them.
      expect(models.filter((model) => model.default).length).toBeLessThanOrEqual(1);
      expect(new Set(models.map((model) => model.id)).size).toBe(models.length);
    }
  });

  // A default behind "More models" would start every new session on a model
  // the picker's first list does not show.
  it('defaults every agent to a current model, never an earlier generation', () => {
    for (const id of CODING_AGENT_IDS) {
      expect(CODING_AGENTS[id].models.find((model) => model.default)?.legacy, id).toBeUndefined();
    }
  });

  // Dropped from the list, a session saved on one would lose its effort.
  it('keeps the earlier Claude models behind More models in Pi and Oh My Pi', () => {
    for (const id of ['pi', 'omp'] as const) {
      expect(
        CODING_AGENTS[id].models.filter((model) => model.legacy).map((model) => model.label),
      ).toEqual(['Opus 5.5', 'Sonnet 5.5', 'Fable 5.1']);
    }
  });

  it('is frozen, like the rest of the catalog', () => {
    for (const id of CODING_AGENT_IDS) {
      expect(Object.isFrozen(CODING_AGENTS[id].launch)).toBe(true);
      const { permission } = CODING_AGENTS[id].launch;
      if (permission) {
        expect(Object.isFrozen(permission)).toBe(true);
        for (const level of SESSION_PERMISSIONS) {
          expect(Object.isFrozen(permission[level].argv)).toBe(true);
          expect(Object.isFrozen(permission[level].env)).toBe(true);
        }
      }
      expect(Object.isFrozen(CODING_AGENTS[id].models)).toBe(true);
    }
  });
});

describe('the runner launch table', () => {
  it('is the committed generation of this catalog, so the host cannot drift from the console', async () => {
    const { readFileSync } = await import('node:fs');
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    // The generator reads the built catalog, as `check:generated` does; the
    // committed Go file must be byte-identical to what it renders now.
    const {
      outputPath,
      render,
      updatesOutputPath,
      renderUpdates,
      hostToolsOutputPath,
      renderHostTools,
    } = require('../../../scripts/emit-agent-catalog.cjs');
    expect(readFileSync(outputPath, 'utf8')).toBe(render());
    expect(readFileSync(updatesOutputPath, 'utf8')).toBe(renderUpdates());
    expect(readFileSync(hostToolsOutputPath, 'utf8')).toBe(renderHostTools());
  });
});

describe('agent updates', () => {
  it('names each CLI’s unattended updater, and none where the updater asks', () => {
    // Read off each CLI's own `--help`; the runner runs these with no terminal.
    expect(AGENT_HOST_SETUP['claude-code']?.update).toEqual(['update']);
    expect(AGENT_HOST_SETUP.codex?.update).toEqual(['update']);
    // `opencode upgrade` asks "Install anyways?" unless told the method, which
    // the runner reads off where the binary lives. Never `curl`: that method
    // reruns `opencode.ai/install`, which checks nothing.
    expect(AGENT_HOST_SETUP.opencode?.update).toEqual(['upgrade', '--method', '<method>']);
    const methods = AGENT_HOST_SETUP.opencode?.updateMethods ?? [];
    expect(methods.map((m) => m.method)).not.toContain('curl');
    // The runner's own install, which is npm's global layout under ~/.local.
    const installed = '/home/j/.local/lib/node_modules/opencode-ai/bin/opencode.exe';
    expect(methods.find((m) => installed.includes(m.pathContains))?.method).toBe('npm');
    expect(AGENT_HOST_SETUP.grok?.update).toEqual(['update']);
    // `qwen update` on an npm install prints instructions and exits 0.
    expect(AGENT_HOST_SETUP.qwen?.update).toBeUndefined();
    expect(AGENT_HOST_SETUP.shell?.update).toBeUndefined();
  });
});

describe('agent installs', () => {
  it('installs every agent as the person, never with sudo, and the blank terminal not at all', () => {
    for (const id of CODING_AGENT_IDS) {
      const install = AGENT_HOST_SETUP[id]?.install;
      // ZCode publishes desktop installers and no terminal CLI release to
      // verify, so the person installs it themselves and the runner probes it.
      // Hermes' only installer is a piped script that checks nothing, so the
      // person runs it; the runner installs nothing it cannot check.
      if (id === 'shell' || id === 'zcode' || id === 'hermes') {
        expect(install).toBeUndefined();
        continue;
      }
      expect(install?.macos, id).toBeTruthy();
      expect(install?.linux, id).toBeTruthy();
      expect(install?.bin.startsWith('~/'), id).toBe(true);
      expect(`${install?.macos}\n${install?.linux}`, id).not.toMatch(/\bsudo\b/);
    }
  });

  it('installs every agent from a download something checks: a verified release or an npm package', () => {
    for (const id of CODING_AGENT_IDS) {
      const install = AGENT_HOST_SETUP[id]?.install;
      for (const script of install ? [install.macos, install.linux] : []) {
        const verified = /^verify "\$tmp\/[^"]+" /m.test(script);
        const fromNpm = /^npm install --global --prefix "\$HOME\/\.local" \S+$/m.test(script);
        // Bun checks a registry tarball's integrity as npm does (omp).
        const fromBun = /^bun install --global \S+$/m.test(script);
        expect(verified || fromNpm || fromBun, id).toBe(true);
        // A fetched script run as it arrived, whole or not.
        expect(script, id).not.toMatch(/\b(ba)?sh "\$tmp"/);
      }
    }
    expect(AGENT_HOST_SETUP.opencode?.install?.bin).toBe('~/.local/bin');
  });

  it('never pipes a download straight into a shell', () => {
    for (const id of CODING_AGENT_IDS) {
      const install = AGENT_HOST_SETUP[id]?.install;
      for (const script of [install?.macos, install?.linux]) {
        expect(script ?? '').not.toMatch(/curl[^\n]*\|\s*(ba)?sh/);
      }
    }
  });
});
