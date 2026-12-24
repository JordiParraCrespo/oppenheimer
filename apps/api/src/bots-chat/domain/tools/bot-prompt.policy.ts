import type { BotApprovalEventStage, BotMessageEvent, BotToolGroup } from '@oppenheimer/shared';
import { approvalAsk } from '../approvals/bot-approval.policy';
import { checkBackPrompt } from '../follow-ups/bot-check-back.policy';
import { githubAskPrompt } from '../github/bot-github-ask.policy';
import { pullRequestWakePrompt } from '../github/bot-pull-request-wake.policy';
import { memorySection } from '../memory/bot-memory.policy';
import { eventNote, type HistoryMessage } from '../messages/bot-history.policy';
import { peerMessagePrompt, peerReplyPrompt } from '../peers/bot-peer-message.policy';
import { canFollowSkill, skillsPromptSection, withBuiltInSkills } from '../skills/bot-skill.policy';
import type { BotSkillView } from '../skills/bot-skill.types';
import { sessionWakePrompt } from '../subscriptions/bot-subscription.policy';
import { taskWakePrompt } from '../subscriptions/bot-task-wake.policy';
import { jobWakePrompt } from '../turns/bot-job-wake.policy';
import { whenSomethingBreaks } from '../turns/bot-recovery.policy';
import { TURN_CONTEXT_TAG } from '../turns/bot-turn-context.policy';
import {
  type AreaIntro,
  BOT_CAPABILITIES,
  type CapabilityFacts,
  TERMINAL_TOOL_NAMES,
} from './bot-capability.policy';
import { type PlainPromptId, promptText } from './bot-prompt-text.policy';

/** One of our tools the turn offers, as the model will see it. */
export interface BotPromptTool {
  name: string;
  /** The first sentence is what the "What you can do" list shows. */
  description: string;
  /** The area it is listed under, as Settings → Permissions groups it. */
  group?: BotToolGroup;
}

/**
 * What a turn's system prompt is built from: the bot as it is when the turn
 * starts. Nothing here changes from one turn to the next unless the bot
 * does, so the prompt is the same bytes every turn and the provider's
 * prompt cache keeps it; the moment a turn runs in is its message's
 * (`composeTurnContext`).
 */
export interface BotPromptInput {
  name: string;
  description: string;
  soul: string;
  instructions: string;
  /** Its own facts kept in mind (`memoryInMind`), oldest first. */
  facts: readonly string[];
  /** What it keeps in mind about the person, shared by every bot of theirs. */
  personFacts?: readonly string[];
  /**
   * What the person wrote about themselves in Settings → Memory, for every
   * bot of theirs; the bots read it and never change it.
   */
  personAbout?: string;
  /** What the turn's engine does on its own (web search, a to-do list), in words. */
  engineCapabilities: readonly string[];
  /** Our tools offered this turn. */
  tools: readonly BotPromptTool[];
  /**
   * Its own skills; those it may use unasked are listed when the turn offers
   * `use_skill`, with the built-ins the turn's tools can follow (`withBuiltInSkills`,
   * `canFollowSkill`).
   */
  skills?: readonly BotSkillView[];
  /**
   * Whether the turn runs as Claude Code in the bot's folder on its home host
   * (`turnPlace`: `home`), with that host's shell and files and none of our tools.
   */
  onHost?: boolean;
}

/** What the sections are decided from: the bot, and what the turn's tools allow. */
interface PromptFacts extends CapabilityFacts {
  input: BotPromptInput;
}

/** One section of the prompt: its words, or null when this turn has none for it. */
type PromptSection = (facts: PromptFacts) => string | null;

/**
 * The documents and memory, the last block before the conversation (#1351),
 * written into the prompt for a bot with no home to read them from: who it
 * is, its job, what the person wrote about themselves, and what it
 * remembers, the general memory before its own. An empty one is left out.
 */
const DOCUMENT_SECTIONS: readonly PromptSection[] = [
  ({ input }) =>
    written(input.soul, (content) => promptText('core/system-documents.soul', { content })),
  ({ input }) =>
    written(input.instructions, (content) =>
      promptText('core/system-documents.instructions', { content }),
    ),
  ({ input }) =>
    written(input.personAbout ?? '', (content) =>
      promptText('core/system-documents.person-about', { content }),
    ),
  ({ input }) => rememberedSection(input.personFacts ?? [], input.facts),
];

/** "What you remember": the general memory, then the bot's own; nothing when both are empty. */
function rememberedSection(general: readonly string[], own: readonly string[]): string | null {
  const parts = [
    listed(general, (facts) => promptText('core/system-documents.general-memory', { facts })),
    listed(own, (facts) => promptText('core/system-documents.own-memory', { facts })),
  ].filter((part): part is string => part !== null);
  return parts.length
    ? promptText('core/system-documents.memory', {
        parts: parts.join('\n\n'),
        language: promptText('core/system-documents.language-note'),
      })
    : null;
}

/**
 * The prompt's sections in the order they are sent, the fixed part first so
 * the provider's cache keeps it (#1351): who the bot is and how work is
 * organized, how it does the work and delegates it (with each capability's
 * part of that loop, `delegation`: working with sessions), how it talks,
 * what it remembers, what it does when something breaks, what it can and
 * cannot do (a closed list, so a missing tool is a plain "I can't" rather
 * than a search of the machine it runs on), the rules no instruction
 * overrides, what holds for each capability the turn can use
 * (`BOT_CAPABILITIES`), its own documents, its skills and memory. A new
 * section is a row; where the row is, is where it is sent. An empty document
 * is left out rather than shown blank.
 */
const SECTIONS: readonly PromptSection[] = [
  ({ input }) => promptText('core/system-identity.opening', { name: input.name }),
  ({ input }) =>
    written(input.description, (description) =>
      promptText('core/system-identity.description', { description }),
    ),
  // In its home the documents are files it reads, and the home is laid out here first.
  ({ input }) => (input.onHost ? promptText('core/system-home.home') : null),
  () => promptText('core/system-how-work-is-organized'),
  () => promptText('core/system-turn-context', { tag: TURN_CONTEXT_TAG }),
  () => promptText('core/system-doing-the-work'),
  () => promptText('core/system-delegate'),
  ...BOT_CAPABILITIES.flatMap((capability) =>
    capability.delegation ? [capability.delegation] : [],
  ),
  () => promptText('core/system-tone'),
  // Memory is something it does only when it can save to it.
  ({ offered }) => (offered.includes('remember') ? memorySection() : null),
  () => whenSomethingBreaks(),
  ({ input, sessions, commands, terminals }) =>
    input.onHost
      ? whatYouCanDoOnHost(input.tools, sessions)
      : whatYouCanDo(input.engineCapabilities, input.tools, sessions, commands, terminals.size > 0),
  () => promptText('core/system-rules'),
  // What holds on every turn for each capability the turn can use, in the list's order.
  ...BOT_CAPABILITIES.flatMap((capability) => capability.sections),
  ({ offered }) => (offered.includes('use_skill') ? null : inlineCapabilitySkills(offered)),
  // In its home its skills are files it reads; elsewhere they are listed here.
  ({ input, offered }) =>
    input.onHost
      ? null
      : skillsPromptSection(
          withBuiltInSkills(input.skills ?? []).filter((skill) => canFollowSkill(skill, offered)),
          { use: offered.includes('use_skill'), save: offered.includes('save_skill') },
        ),
  ({ input }) => (input.onHost ? promptText('core/system-home.documents') : null),
  // While it has no job yet, how a new bot meets the person and takes one on.
  ({ input }) =>
    input.onHost || input.instructions.trim() ? null : gettingStarted(input.name, input.tools),
  ...DOCUMENT_SECTIONS.map(
    (section): PromptSection =>
      (facts) =>
        facts.input.onHost ? null : section(facts),
  ),
];

/**
 * The capabilities' skills this turn could follow, in full, for a turn that
 * cannot read skills (the owner turned `use_skill` Off): their how-to was a
 * section of the prompt until 2026-11-23, and a bot that cannot read it
 * would lose it.
 */
function inlineCapabilitySkills(offered: readonly string[]): string | null {
  const skills = BOT_CAPABILITIES.flatMap((capability) => capability.skills).filter((skill) =>
    canFollowSkill(skill, offered),
  );
  if (skills.length === 0) return null;
  return skills
    .map((skill) => promptText('skills/system.inline', { name: skill.name, body: skill.body }))
    .join('\n\n');
}

/** What `words` makes of a text someone wrote, trimmed; nothing when they wrote none. */
function written(text: string, words: (text: string) => string): string | null {
  const trimmed = text.trim();
  return trimmed ? words(trimmed) : null;
}

/** What `words` makes of facts as a list, one to a line; nothing when there are none. */
function listed(facts: readonly string[], words: (list: string) => string): string | null {
  return facts.length ? words(facts.map((fact) => `- ${fact}`).join('\n')) : null;
}

/**
 * The bot's system prompt. It is the whole prompt: no engine default comes
 * before it. It is `SECTIONS`, each asked for its words and those with none
 * left out. The facts of the moment (the time, the hosts) are not here: they
 * open the turn's message, in a block the prompt tells the model to trust.
 * The words are prose in `prompts/*.md` (`promptText`); what is here decides
 * which are sent.
 */
export function composeBotSystemPrompt(input: BotPromptInput): string {
  const facts: PromptFacts = {
    input,
    offered: input.tools.map((tool) => tool.name),
    sessions: offersSessions(input.tools),
    commands: offersCommands(input.tools),
    terminals: offeredTerminalTools(input.tools),
  };
  return SECTIONS.flatMap((section) => section(facts) ?? []).join('\n\n');
}

/**
 * A new bot's first chat (#1351, the friendly version): while
 * INSTRUCTIONS.md is empty the bot meets the person, suggests a name of its
 * own and takes on one job, rather than waiting for the person to find
 * Settings. What it says it can help with, and what it offers to help
 * connect, come from the areas its turn's tools act in, so a tool the turn
 * lacks is never promised.
 */
function gettingStarted(name: string, tools: readonly BotPromptTool[]): string {
  const connects = offeredAreas(tools).flatMap((area) =>
    area.connects ? [promptText(area.connects)] : [],
  );
  return promptText('core/system-getting-started.body', {
    name,
    areas: helpAreas(tools),
    projectCheck: tools.some((tool) => tool.name === 'list_projects')
      ? promptText('core/system-getting-started.project-check')
      : '',
    connect: connects.length
      ? `\n${promptText('core/system-getting-started.connect', { services: connects.join(', ') })}`
      : '',
  });
}

/**
 * What a new bot tells the person it can do for them, one phrase per area of
 * tools its turn offers. Keyed by the tools that act, not by area, so an area
 * the turn can only read (a read-only credential, a tool switched Off) is not
 * promised: an eval of a bot with `list_hosts` alone offered to start coding
 * agents.
 */
const AREA_INTROS: readonly AreaIntro[] = BOT_CAPABILITIES.flatMap(
  (capability) => capability.intros,
);

function offeredAreas(tools: readonly BotPromptTool[]): readonly AreaIntro[] {
  const offered = new Set(tools.map((tool) => tool.name));
  return AREA_INTROS.filter((area) => area.doneBy.some((name) => offered.has(name)));
}

/** What it can help with, in general terms, from the areas its turn can act in. */
function helpAreas(tools: readonly BotPromptTool[]): string {
  const areas = offeredAreas(tools);
  return areas.length
    ? promptText('core/system-getting-started.help-areas', {
        areas: areas.map((area) => promptText(area.does)).join('; '),
      })
    : promptText('core/system-getting-started.answering-questions');
}

/** How the prompt names each area of tools: the bot's own, then each capability's, in the list's order. */
const TOOL_GROUP_LABELS: ReadonlyMap<BotToolGroup, string> = new Map([
  ['self', 'Yourself (memory, skills, goals, loops, questions, notices)'],
  ...BOT_CAPABILITIES.flatMap((capability) =>
    capability.lists ? [[capability.lists.group, capability.lists.label] as const] : [],
  ),
]);

/**
 * The closed list of what the bot can do: the engine's own abilities in
 * words, then our tools by name, area by area. The tools' definitions carry
 * what each does, so the list names them rather than repeating them: it was
 * 62% of the prompt when it quoted each tool's first sentence.
 */
function whatYouCanDo(
  engine: readonly string[],
  tools: readonly BotPromptTool[],
  sessions: boolean,
  commands: boolean,
  terminals: boolean,
): string {
  const lines = toolLines(engine, tools);
  if (lines.length === 0) lines.push(promptText('core/system-what-you-can-do.answer-only'));
  const reachable = [
    promptText(REACHABLE[`${commands}:${terminals}`]),
    ...(offersTool(tools, 'use_computer')
      ? [promptText('core/system-what-you-can-do.and-a-screen')]
      : []),
    ...(offersTool(tools, 'use_browser')
      ? [promptText('core/system-what-you-can-do.and-a-browser')]
      : []),
  ].join(' ');
  const refusal = promptText('core/system-what-you-can-do.plain-refusal');
  const closing = sessions
    ? [reachable, promptText('core/system-what-you-can-do.code-work-goes-to-sessions'), refusal]
    : [reachable, refusal];
  return promptText('core/system-what-you-can-do.body', {
    lines: lines.join('\n'),
    closing: closing.join(' '),
  });
}

/** The engine's abilities in words, then our tools by name, area by area, one line each. */
function toolLines(engine: readonly string[], tools: readonly BotPromptTool[]): string[] {
  const byGroup = new Map<string, string[]>();
  for (const tool of tools) {
    const label = (tool.group && TOOL_GROUP_LABELS.get(tool.group)) || 'Other';
    byGroup.set(label, [...(byGroup.get(label) ?? []), `\`${tool.name}\``]);
  }
  const order = [...TOOL_GROUP_LABELS.values(), 'Other'];
  return [
    ...engine.map((capability) => `- ${capability}`),
    ...order.flatMap((label) => {
      const names = byGroup.get(label);
      return names ? [`- ${label}: ${names.join(', ')}`] : [];
    }),
  ];
}

/**
 * The section for a turn on the bot's home host: Oppenheimer's tools, which
 * the runner hands Claude Code, by area, and then the host's shell and the
 * bot's folder, which are its own there. Not a closed list: Claude Code's
 * own tools (the shell, files, the web) come on top.
 */
function whatYouCanDoOnHost(tools: readonly BotPromptTool[], sessions: boolean): string {
  const lines = toolLines([], tools);
  return promptText('core/system-what-you-can-do.on-host', {
    lines:
      lines.length > 0
        ? lines.join('\n')
        : promptText('core/system-what-you-can-do.on-host-no-tools'),
    codeWork: sessions ? promptText('core/system-what-you-can-do.code-work-goes-to-sessions') : '',
  });
}

/**
 * Which closing line the closed list ends with, by what the bot can run on a
 * host: `${commands}:${terminals}`.
 */
const REACHABLE: Readonly<Record<`${boolean}:${boolean}`, PlainPromptId>> = {
  'false:false': 'core/system-what-you-can-do.nothing-else',
  'true:false': 'core/system-what-you-can-do.nothing-else-but-commands',
  'false:true': 'core/system-what-you-can-do.nothing-else-but-terminals',
  'true:true': 'core/system-what-you-can-do.nothing-else-but-commands-and-terminals',
};

/** Whether the turn offers the tool `name`. */
function offersTool(tools: readonly BotPromptTool[], name: string): boolean {
  return tools.some((tool) => tool.name === name);
}

/** Which of the terminal tools the turn is offered; empty when none. */
function offeredTerminalTools(tools: readonly BotPromptTool[]): ReadonlySet<string> {
  return new Set(tools.map((tool) => tool.name).filter((name) => TERMINAL_TOOLS.has(name)));
}

const TERMINAL_TOOLS: ReadonlySet<string> = new Set(TERMINAL_TOOL_NAMES);

/** Whether the turn may run a program on a host (`run_command`). */
function offersCommands(tools: readonly BotPromptTool[]): boolean {
  return tools.some((tool) => tool.name === 'run_command');
}

/** Whether the turn may start a session, so the prompt may promise code work. */
function offersSessions(tools: readonly BotPromptTool[]): boolean {
  return tools.some((tool) => tool.name === 'sessions_start');
}

/** What an approval's turn is asked: what came of the card, then what to do about it. */
function approvalPrompt(content: string, stage?: BotApprovalEventStage): string {
  return `${eventNote(content)}\n\n${approvalAsk(stage)}`;
}

/**
 * The prompt of a turn an event opened, one case per kind, so a new kind is
 * a case the compiler asks for. A routine's opening already says what to do
 * (`routineOpening`), and so do a goal's continuation
 * (`goalContinuationText`) and a loop's run (`loopRunText`), so each is read
 * as the note it is.
 */
function eventPrompt(event: BotMessageEvent, content: string): string {
  switch (event.kind) {
    case 'approval':
      return approvalPrompt(content, event.stage);
    case 'question':
    case 'form':
      return `${eventNote(content)}\n\n${promptText('core/wake-question-answered')}`;
    case 'bot_message':
      return peerMessagePrompt(event, content);
    case 'bot_reply':
      return peerReplyPrompt(event, content);
    case 'session':
      return sessionWakePrompt(event, content);
    case 'pull_request':
      return pullRequestWakePrompt(event, content);
    case 'github_ask':
      return githubAskPrompt(content);
    case 'task':
      return taskWakePrompt(event, content);
    case 'check_back':
      return checkBackPrompt(event, content);
    case 'job':
      return jobWakePrompt(event, content);
    case 'routine':
    case 'goal':
    case 'loop':
    case 'dream':
    case 'compaction':
      return eventNote(content);
    // The reader takes a kind it does not know as no event (`toMessageEvent`), so none
    // gets here; `never` is what makes a new kind a case the compiler asks for.
    default:
      throw new Error(
        `An event of no known kind opened a turn: ${String((event satisfies never as { kind?: unknown }).kind)}`,
      );
  }
}

/**
 * What a turn is asked: your message as you wrote it, or, for a turn an event
 * opened, the event with what to do about it (`eventPrompt`). An event
 * this version cannot read is told as an approval's, as it always was.
 */
export function botTurnPrompt(opening: HistoryMessage | null): string {
  if (!opening) return '';
  if (opening.role !== 'event') return opening.content;
  const event = opening.event;
  return event ? eventPrompt(event, opening.content) : approvalPrompt(opening.content);
}

/** The most a home's `USER.md` holds (OpenClaw’s figure). */
export const BOT_USER_FILE_MAX_CHARS = 4_000;

/**
 * A home's `USER.md`: what the person wrote about themselves, then the facts
 * shared with every bot, the newest kept when they do not all fit.
 */
export function composeBotUserFile(about: string, facts: readonly string[]): string {
  const render = (kept: readonly string[]) =>
    promptText('core/system-home.user-file', {
      about: about.trim() || '-',
      facts: kept.length ? kept.map((fact) => `- ${fact}`).join('\n') : '-',
    });
  let kept = [...facts];
  let file = render(kept);
  while (file.length > BOT_USER_FILE_MAX_CHARS && kept.length > 0) {
    kept = kept.slice(1);
    file = render(kept);
  }
  return Array.from(file).slice(0, BOT_USER_FILE_MAX_CHARS).join('');
}

/** A new home's `MEMORY.md`, from the facts the bot kept before it had one. */
export function composeBotMemorySeed(facts: readonly string[]): string {
  return promptText('core/system-home.memory-seed', {
    facts: facts.map((fact) => `- ${fact}`).join('\n'),
  });
}
