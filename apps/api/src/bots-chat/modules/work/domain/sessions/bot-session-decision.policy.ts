import type { AnswerSessionDecisionDto, BotPermission, SessionDecision } from '@oppenheimer/shared';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { clippedForCard, cut } from '../../../../domain/tools/bot-tool-text.policy';

/**
 * What a bot may answer on its own when a session it follows is blocked
 * (`answer_session`). A bot unblocks a session as a person
 * who delegated the work would: questions about how to do the task and
 * permissions for the steps it needs, each with its reason. Who decides is
 * the bot's preset: under Full access the bot does, destructive approvals
 * included; under Auto the person does, and letting the agent run
 * something destructive is put to them on a card of its own even past what
 * they allowed before. And how that goes in words: the decision as the bot
 * reads it, and its answer as the card says it.
 */

/**
 * What a permission dialog asks about when it names something that cannot
 * be taken back: a recursive delete, a history rewrite or a forced
 * push, changes thrown away, wiping a disk or a database, root. Read on the dialog's title and
 * the command or file it shows. A command's flags are found anywhere in
 * it, before or after its operands (`rm dir -rf`, `git reset HEAD~3
 * --hard`), and a git command past its global options (`git -C <path>
 * push --force`); a command ends at a line, `;`, `&` or `|`.
 */
const ARGS = String.raw`[^\n;&|]*`;
const GIT = String.raw`\bgit\b${ARGS}?\s`;
/** An interpreter's own options, before a script or its code: `-u`, `-W ignore`, never `-m <module>`. */
const OPTIONS = String.raw`(?:\s+-(?!m\b)\S+(?:\s+[^\s;&|<-]\S*)?)*?`;
const SHELL = String.raw`\b(?:ba|z|da|k|a|fi)?sh\b`;
const INTERPRETER = String.raw`(?:python[\d.]*|node|bun|deno|perl|ruby|php)`;
/** The end of a command, a lone `-` (read the script from stdin) before it or not. */
const END = String.raw`(?:\s+-)?\s*(?:$|[\n;&|)}])`;
/** An interpreter given no script: options alone, or `-`, read the code off stdin. Not `-m <module>`. */
const FROM_STDIN = String.raw`(?:\s+-(?!m\b)\S+)*(?:${END}|\s+-\s)`;
/** What may stand before a command and still run it: `env FOO=1`, `timeout 60`, `(`, `/usr/bin/`. */
const WRAPPED = String.raw`[\s({!]*(?:(?:\S*/)?(?:env|exec|command|nohup|time|timeout|nice|stdbuf|xargs)\s${ARGS}?)?(?:\w+=\S*\s+)*(?:\S*/)?`;
/** `git checkout` itself, past git's own options only, so a commit's message naming a checkout is not one. */
const CHECKOUT = String.raw`\bgit(?:[ \t]+-[cC][ \t]+\S+|[ \t]+--?\w\S*)*[ \t]+checkout\b`;
const DESTRUCTIVE: readonly RegExp[] = [
  new RegExp(String.raw`\brm\b${ARGS}\s(?:-[a-z]*r[a-z]*\b|--recursive\b)`, 'i'),
  /\b(?:rimraf|shred|mkfs(?:\.\w+)?|wipefs)\b/i,
  new RegExp(String.raw`\bfind\b${ARGS}\s-delete\b`, 'i'),
  // A forced push, or one that deletes on the remote (`--delete`, `-d`, `:main`, `--mirror`).
  new RegExp(
    String.raw`${GIT}push\b${ARGS}(?:\s--(?:force(?:-with-lease)?|delete|mirror)\b|\s-[a-z]*[fd][a-z]*\b|\s[+:]\S)`,
    'i',
  ),
  new RegExp(String.raw`${GIT}reset\b${ARGS}\s--hard\b`, 'i'),
  new RegExp(String.raw`${GIT}clean\b${ARGS}\s(?:-[a-z]*f[a-z]*\b|--force\b)`, 'i'),
  // `-D` and `-M` delete or overwrite a branch whatever its state; `-d` alone
  // refuses an unmerged one, so this one is case-sensitive.
  new RegExp(String.raw`${GIT}branch\b${ARGS}\s-[a-zA-Z]*[DM][a-zA-Z]*\b`),
  // `-d` with `-f` in any spelling (`-df`, `-d -f`, `--delete --force`) is `-D`.
  new RegExp(
    String.raw`${GIT}branch\b(?=${ARGS}\s(?:-[a-z]*d[a-z]*\b|--delete\b))(?=${ARGS}\s(?:-[a-z]*f[a-z]*\b|--force\b))`,
  ),
  new RegExp(String.raw`${GIT}filter-(?:branch|repo)\b`, 'i'),
  // Changes thrown away. `git restore --staged` alone only unstages; `-W` with it does not.
  new RegExp(
    String.raw`${GIT}restore\b(?!(?=${ARGS}\s(?:--staged|-S)\b)(?!${ARGS}\s(?:--worktree\b|-[A-Za-z]*W)))`,
  ),
  // A checkout of paths (after `--`, `.`, or a name with an extension) or a forced one, not of a branch.
  new RegExp(
    String.raw`${GIT}checkout\b${ARGS}\s(?:--(?:\s|$)|-[a-z]*f[a-z]*\b|--force\b|\.{1,2}(?:[\s/]|$)|[^\s-]\S*\.[a-z]\w*(?:\s|$))`,
    'i',
  ),
  // The same with a commit before the paths, or a directory; and `-B`, which moves a branch.
  new RegExp(
    String.raw`${CHECKOUT}(?!${ARGS}\s(?:-b|-t|--track|--orphan)\b)${ARGS}?[ \t](?:[^\s;&|<>-][^\s;&|<>]*[ \t]+[^\s;&|<>-][^\s;&|<>]*(?=[\s;&|]|$)|[^\s;&|<>-][^\s;&|<>]*/(?=[\s;&|]|$))`,
  ),
  new RegExp(String.raw`${CHECKOUT}${ARGS}\s-[a-zA-Z]*B`),
  new RegExp(String.raw`${GIT}rm\b${ARGS}\s(?:-[a-z]*f[a-z]*\b|--force\b)`, 'i'),
  new RegExp(
    String.raw`${GIT}switch\b${ARGS}\s(?:-[a-zA-Z]*[fC][a-zA-Z]*\b|--force\b|--discard-changes\b)`,
  ),
  new RegExp(String.raw`${GIT}stash\s+(?:drop|clear)\b`, 'i'),
  new RegExp(String.raw`${GIT}worktree\s+remove\b${ARGS}\s(?:-f+|--force)\b`, 'i'),
  new RegExp(String.raw`\b(?:find\b${ARGS}\s-(?:exec|ok)(?:dir)?|xargs)\b${ARGS}[\s/]rm\b`, 'i'),
  // The same deletes, named in a script's words.
  /\b(?:rmtree|rmSync|rmdirSync|unlinkSync|os\.remove|os\.unlink)\b/,
  /\bdrop\s+(?:table|database|schema)\b/i,
  /\btruncate\s+table\b/i,
  new RegExp(String.raw`\bdd\b${ARGS}\bof=`, 'i'),
  /\bsudo\b/i,
  /\brecursive(?:ly)?\s+delet/i,
];

/**
 * What runs code nobody can judge from the dialog: a script written on an
 * interpreter's command line, or a download piped into a shell.
 */
const UNREADABLE: readonly RegExp[] = [
  // Code on an interpreter's command line, or fed to it, whatever it says it does.
  new RegExp(String.raw`\bpython[\d.]*${OPTIONS}\s+-[bBdEhiIOPqRsSuvVx]*c`),
  new RegExp(
    String.raw`\b(?:node|bun|tsx|ts-node)${OPTIONS}\s+(?:-(?:e|p|pe)\b|--eval\b|--print\b)`,
  ),
  /\bdeno\s+eval\b/,
  new RegExp(String.raw`\b(?:perl|ruby)${OPTIONS}\s+-\w*[eE]`),
  new RegExp(String.raw`\bphp${OPTIONS}\s+-r`),
  new RegExp(String.raw`\b${INTERPRETER}\b${ARGS}<[<(]`),
  new RegExp(String.raw`\|&?${WRAPPED}(?:${SHELL}|${INTERPRETER}${FROM_STDIN})`),
  // A download, then something run: what it runs may be what it just fetched.
  new RegExp(
    String.raw`\b(?:curl|wget)\b[\s\S]*(?:[;\n]|&&|\|\|)${WRAPPED}(?:${SHELL}|${INTERPRETER}\s|source\s|chmod\s|\.{1,2}/|\.\s)`,
  ),
  // A shell given what another command prints.
  new RegExp(
    String.raw`(?:${SHELL}|\bsource\b|(?:^|[\n;&|]\s*)\.)${ARGS}\s(?:<\(|-\w*c\s+(?:\$\(|curl\b|wget\b))`,
  ),
  /(?:^|[\n;&|(]\s*)eval\s/,
];

/** Whether a permission option turns the dialog down ("No", "No, and tell Claude…"). */
function refuses(label: string): boolean {
  return /^\s*(?:no\b|deny\b|reject\b|cancel\b)/i.test(label);
}

/**
 * The dialog's words as a shell would read its command: a line continued
 * with `\\` joined to the next, and quotes dropped, so `git push origin
 * "+main"` and `rm "-rf" x` read as they run.
 */
function commandText(decision: { title: string; detail: string | null }): string {
  return `${decision.title}\n${decision.detail ?? ''}`
    .replace(/\\\r?\n\s*/g, ' ')
    .replace(/["'`]/g, '');
}

/** The dialog's own heading over what it asks about: "Bash command", "Bash command · from the general-purpose agent". */
const DIALOG_HEADING = /^[A-Z][\w ()·-]{0,60}$/;

/** The runner keeps the 12 lines over the question, and drops a blank one at the top. */
const DETAIL_LINES_KEPT = 11;

/**
 * A command not all of which was read, so what is missing could be anything:
 * cut to fit (`…` at its end), or its top scrolled past the lines the runner
 * keeps, which leaves the dialog's heading out or fills them. An edit's long
 * diff is cut too, and what it does is in its title. "Do you want to
 * proceed?" with nothing over it was not read at all.
 */
function isCutCommand(decision: { title: string; detail: string | null }): boolean {
  if (/\b(?:edit|create|write|overwrite)\b/i.test(decision.title)) return false;
  const lines = decision.detail?.trim().split('\n') ?? [];
  if (lines.length === 0) return /^do you want to proceed\b/i.test(decision.title.trim());
  return (
    lines.length >= DETAIL_LINES_KEPT ||
    !DIALOG_HEADING.test(lines[0].trim()) ||
    lines[lines.length - 1].endsWith('…')
  );
}

/** Whether a dialog asks to let something destructive run, or something that cannot be read. */
export function isDestructiveDecision(decision: SessionDecision): boolean {
  if (decision.kind !== 'permission') return false;
  const command = commandText(decision);
  return (
    isCutCommand(decision) ||
    UNREADABLE.some((pattern) => pattern.test(command)) ||
    DESTRUCTIVE.some((pattern) => pattern.test(command))
  );
}

/**
 * Whether an answer must be the person's own call, on a card offering only
 * it, past any grant. The bot's preset decides who answers: under Full
 * access the bot does, always; under Auto the person does when the
 * answer lets a destructive dialog through, or when the session could not
 * be read (`session` null), since what it would let through is unknown.
 * Turning a dialog down, or answering a question, follows the bot's
 * permissions. An answer to a decision the session no longer waits on is
 * refused before this matters.
 */
export function answerNeedsPerson(
  session: { pendingDecision: SessionDecision | null } | null,
  answer: { decisionId: string; option?: number },
  permission: BotPermission,
): boolean {
  if (permission === 'full') return false;
  if (!session) return true;
  const decision = session.pendingDecision;
  if (!decision || decision.id !== answer.decisionId || decision.kind !== 'permission') {
    return false;
  }
  if (answer.option === undefined) return false;
  const option = decision.options[answer.option];
  if (!option || refuses(option.label)) return false;
  return isDestructiveDecision(decision);
}

/** How much of what a permission is about its lines show, in characters. */
const DECISION_DETAIL_MAX = 500;
/** How much of what an option says of itself its line shows, in characters. */
const OPTION_DESCRIPTION_MAX = 120;

/** The pending decision of a session, as lines a bot reads before answering it. */
export function describeDecision(decision: SessionDecision): string[] {
  if (decision.kind === 'permission') {
    return [
      promptText('sessions/tools.describe-decision', { id: decision.id, title: decision.title }),
      ...(decision.detail ? [`  about: ${cut(decision.detail, DECISION_DETAIL_MAX)}`] : []),
      ...decision.options.map((option, index) => `  option ${index}: ${option.label}`),
    ];
  }
  return [
    `- waiting on ${decision.questions.length === 1 ? 'a question' : `${decision.questions.length} questions`} (decision ${decision.id}):`,
    ...decision.questions.flatMap((question, index) => [
      `  question ${index}${question.multiSelect ? ' (several may be picked)' : ''}: ${question.question}`,
      ...question.options.map(
        (option, pick) =>
          `    pick ${pick}: ${option.label}${option.description ? ` (${cut(option.description, OPTION_DESCRIPTION_MAX)})` : ''}`,
      ),
    ]),
  ];
}

/** An `answer_session` call, as its input names it. */
export interface DecisionAnswerInput {
  decision_id: string;
  answers?: { picks: number[]; other?: string }[];
  option?: number;
}

/** A session as a card names it. */
export interface NamedSession {
  id: string;
  name: string;
  pendingDecision: SessionDecision | null;
}

/**
 * The Needs input card's line for `answer_session`, read against what the
 * session waits on now, so the card names the options rather than their
 * indexes: "Answer "Fix login"'s permission dialog "Run pnpm test?": Yes".
 * A refusal when nothing it names is pending, or the answer does not fit.
 */
export function decisionAnswerSummary(
  input: DecisionAnswerInput,
  session: NamedSession,
): { line: string } | { refusal: string } {
  const decision = session.pendingDecision;
  if (!decision || decision.id !== input.decision_id) {
    return {
      refusal: decision
        ? promptText('sessions/tools.decision-changed', {
            id: session.id,
            id2: decision.id,
            decisionId: input.decision_id,
          })
        : promptText('sessions/tools.decision-none', {
            id: session.id,
          }),
    };
  }
  if (decision.kind === 'permission') {
    const option = input.option === undefined ? undefined : decision.options[input.option];
    if (!option) {
      return {
        refusal: promptText('sessions/tools.decision-needs-option', {
          optionsCount: String(decision.options.length - 1),
        }),
      };
    }
    return {
      line: `Answer "${session.name}"'s dialog "${clippedForCard(decision.title)}": ${option.label}`,
    };
  }
  const answers = input.answers;
  if (!answers || answers.length !== decision.questions.length) {
    return {
      refusal: promptText('sessions/tools.decision-needs-answers', {
        questionsCount: String(decision.questions.length),
      }),
    };
  }
  const said = decision.questions.map((question, index) => {
    const answer = answers[index] ?? { picks: [] };
    const labels = answer.picks.map((pick) => question.options[pick]?.label ?? `option ${pick}`);
    if (answer.other?.trim()) labels.push(`"${answer.other.trim()}"`);
    return `${clippedForCard(question.question)} ${labels.join(', ') || '(nothing)'}`;
  });
  return { line: `Answer "${session.name}": ${clippedForCard(said.join('; '))}` };
}

/** An `answer_session` call as the sessions' answer: words of the bot's own trimmed, none as null. */
export function decisionAnswerOf(input: DecisionAnswerInput): AnswerSessionDecisionDto {
  return {
    id: input.decision_id,
    answers: input.answers?.map((answer) => ({
      picks: answer.picks,
      other: answer.other?.trim() || null,
    })),
    option: input.option,
  };
}
