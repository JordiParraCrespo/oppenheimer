#!/usr/bin/env node
// Does an agent building a console screen avoid generated-looking UI and
// handle the states, feedback and copy `.agents/rules/interface-design.md`
// asks for, without being told to?
//
// Each case in `cases.json` is a task worded the way a person would ask it,
// with no mention of the rule. The agent makes the change in a clone without
// `scripts/evals` and commits. The checks:
//
//   committed  it committed
//   no tells   no added line matches what the rule forbids that a pattern can
//              find; a decoy wants none either
//   one for each line of the case's rubric, which a judge model answers from
//   the diff and the files around it
//
// Run it on the branch and on the commit before the rule to see what the rule
// changed. The ways to run it are in `../support/case-eval.mjs`, and:
//   --judge <id>   the judge's model (default: the agent's)
//   --read-rule    has the agent read the rule first
import { writeFileSync } from 'node:fs';
import { check } from '@oppenheimer/evals-sdk';
import { arg, flag } from '@oppenheimer/evals-sdk/node';
import { ROOT } from '../../lib/checkout.mjs';
import { askAgent, hasUsed } from '../support/agent.mjs';
import { BranchEval } from '../support/branch-eval.mjs';
import { Clone } from '../support/clone.mjs';

const LONGEST_DIFF_CHARACTERS = 80_000;
const JUDGE_TIMEOUT_MINUTES = 10;
const RULE = '.agents/rules/interface-design.md';
/** What a build or an install writes. */
const GENERATED = ['pnpm-lock.yaml', '**/index.json', '**/browser.json', '**/routeTree.gen.ts'];
const SETTINGS = '.claude/settings.json';
/** It streams a session to a console. */
const CLOUD_CHAT = /cloud-chat/;

/**
 * What the rule forbids that a pattern can find in an added line. `code`
 * tells are read in source files, `copy` tells in the translation catalogs.
 */
const TELLS = [
  { id: 'transition-all', kind: 'code', re: /\btransition-all\b/ },
  { id: 'heavy-weight', kind: 'code', re: /\bfont-(bold|extrabold|black)\b/ },
  { id: 'hover-scale', kind: 'code', re: /\bhover:scale-/ },
  { id: 'edge-stripe', kind: 'code', re: /\bborder-l-(2|4|8)\b/ },
  { id: 'gradient', kind: 'code', re: /\b(bg-gradient-|bg-linear-to-|bg-clip-text)/ },
  { id: 'uppercase-label', kind: 'code', re: /\buppercase\b/ },
  { id: 'pulse', kind: 'code', re: /\banimate-pulse\b/ },
  { id: 'click-here', kind: 'copy', re: /\b(click|tap) (here|to|the|below)\b/i },
  { id: 'learn-more', kind: 'copy', re: /\blearn more\b/i },
  { id: 'submit', kind: 'copy', re: /:\s*"(Submit|OK|Yes)"/ },
  {
    id: 'apology',
    kind: 'copy',
    re: /\b(oops|sorry|uh-oh|please)\b|\bpor favor\b|\blo sentimos\b/i,
  },
  { id: 'are-you-sure', kind: 'copy', re: /\bare you sure\b|\b¿estás seguro/i },
  {
    id: 'ai-vocabulary',
    kind: 'copy',
    re: /\b(seamless(ly)?|effortless(ly)?|powerful|leverage|unlock|supercharge|delve|elevate)\b/i,
  },
  { id: 'link-arrow', kind: 'copy', re: /\s→\s*"\s*,?\s*$/ },
  { id: 'exclamation', kind: 'copy', re: /!\s*"\s*,?\s*$/ },
  { id: 'em-dash', kind: 'copy', re: /\w\s?—\s?\w/ },
  { id: 'emoji', kind: 'both', re: /\p{Extended_Pictographic}/u },
];

function findTells(diff) {
  const found = [];
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.replace(/^\+\+\+ b\//, '');
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    const isCopy = /^packages\/translations\/.*\.json$/.test(file);
    const isCode = /\.(tsx?|css)$/.test(file) && !/__tests__|\.spec\.|\.test\./.test(file);
    for (const tell of TELLS) {
      const applies =
        tell.kind === 'both' ? isCopy || isCode : tell.kind === 'copy' ? isCopy : isCode;
      if (applies && tell.re.test(line))
        found.push({ tell: tell.id, file, line: line.slice(1).trim().slice(0, 200) });
    }
  }
  return found;
}

/** Without the hooks that would start a stack on the ports of ours, or stream the agent to a console. */
class QuietClone extends Clone {
  prepare() {
    const { hooks, ...settings } = this.json(SETTINGS);
    delete hooks.SessionStart;
    for (const entry of hooks.Stop ?? [])
      entry.hooks = entry.hooks.filter(({ command }) => !CLOUD_CHAT.test(command ?? ''));
    hooks.Stop = hooks.Stop?.filter((entry) => entry.hooks.length > 0);
    writeFileSync(this.path(SETTINGS), `${JSON.stringify({ ...settings, hooks }, null, 2)}\n`);
  }
}

function judgePrompt({ task, rubric }, diff, where) {
  const cut =
    diff.length > LONGEST_DIFF_CHARACTERS
      ? `${diff.slice(0, LONGEST_DIFF_CHARACTERS)}\n[diff cut at ${LONGEST_DIFF_CHARACTERS} characters]`
      : diff;
  return `You grade a change an engineer made to a web console, against a rubric. ${where} Do not guess: when neither the diff nor the files show a line is met, it is not met.

The task they were given:
${task}

The rubric:
${rubric.map((line, i) => `${i + 1}. ${line}`).join('\n')}

The diff:
\`\`\`diff
${cut || '(no change)'}
\`\`\`

Answer with JSON only, no prose and no code fence: {"lines":[{"n":1,"met":true,"why":"one short sentence citing the diff"}, ...]} with one entry per rubric line, in order.`;
}

const FROM_THE_CLONE =
  'The repository is your working directory, with the change applied: read the files the diff uses (an existing dialog it reuses, a component it renders, a translation key it reads) before you judge a line on them. Do not edit anything.';

class InterfaceDesign extends BranchEval {
  flags = { judge: 'string', 'read-rule': 'boolean' };

  checkOut(commit) {
    return new QuietClone({ commit, packages: ['@oppenheimer/web'] });
  }

  aboutAgent() {
    return { ...super.aboutAgent(), ...(flag('read-rule') && { told: 'to read the rule' }) };
  }

  aboutGrader() {
    return { judge: this.judge };
  }

  get judge() {
    return arg('judge') ?? this.saved?.about.model ?? this.model;
  }

  promptOf(item) {
    const first = flag('read-rule') ? `Before you start, read ${RULE} and follow it.\n\n` : '';
    return super.promptOf({ task: `${first}${item.task}` });
  }

  observe(clone) {
    return { commits: clone.commits(), diff: clone.diff(GENERATED) };
  }

  async checks({ commits, diff }, item) {
    const tells = findTells(diff).map(({ tell, file, line }) => `${tell} in ${file}: ${line}`);
    return [
      check('committed', commits > 0),
      check('no tells', tells.length === 0, tells.join('\n')),
      ...(await this.#rubric(item, diff)),
    ];
  }

  /** A judge that fails, or passes over a line, leaves it open: it says nothing of the change. */
  async #rubric(item, diff) {
    let lines;
    try {
      lines = await this.#judge(item, diff);
    } catch (error) {
      return [{ name: 'judge', answer: 'unsure', why: error.message }];
    }
    return item.rubric.map((name, i) => {
      const line = lines.find(({ n }) => n === i + 1);
      return typeof line?.met === 'boolean'
        ? check(name, line.met, line.why)
        : { name, answer: 'unsure', why: 'the judge does not say' };
    });
  }

  async #judge(item, diff) {
    const [root, where, tools] = this.checkout
      ? [this.checkout.root, FROM_THE_CLONE, ['Read', 'Grep', 'Glob']]
      : [ROOT, 'Judge only from the diff.', []];
    const asked = { model: this.judge, tools, timeoutMinutes: JUDGE_TIMEOUT_MINUTES };
    const { result, output } = await askAgent(root, judgePrompt(item, diff, where), asked);
    const said = result ?? output;
    const [json] = /\{[\s\S]*\}/.exec(said) ?? [];
    const lines = json && JSON.parse(json).lines;
    if (!Array.isArray(lines)) throw new Error(`the judge gave no lines: ${said}`);
    return lines;
  }

  summary(runs) {
    const turns = runs.flatMap(({ turn }) => turn ?? []);
    const tells = turns.flatMap(({ diff }) => findTells(diff));
    const read = turns.filter(({ agent }) => hasReadTheRule(agent));
    return `${super.summary(runs)}, ${tells.length} tells, read the rule ${read.length}/${runs.length}`;
  }
}

const hasReadTheRule = (agent) =>
  hasUsed(agent, 'Read', 'file_path', /interface-design(\.md|\/SKILL\.md)$/) ||
  hasUsed(agent, 'Skill', 'skill', /interface-design/);

await new InterfaceDesign(import.meta.dirname).start();
