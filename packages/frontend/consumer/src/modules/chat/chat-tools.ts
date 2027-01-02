import { commandLine } from '@oppenheimer/shared';
import type { ChatItemTodo, ChatToolItemType } from '@oppenheimer/shared/schemas/chat-item';

/**
 * What a tool call is, whichever chat it is in: a coding agent's session
 * transcript or a bot's chat.
 * One table of the tools the chat knows, one rule for MCP names, one rule
 * for what a call was pointed at and one for its name in words, so the two
 * chats never disagree about what `WebSearch` or `TodoWrite` is. The words a
 * chat says are its caller's (`t()`); this says which kind of call it is,
 * which glyph it wears and what it acted on.
 */

/** A tool call's kind: the verb a chat words it with. The tools are classified, never listed. */
export type ChatToolKind =
  | 'command'
  | 'read'
  | 'edit'
  | 'write'
  | 'search'
  | 'web'
  | 'todo'
  | 'agent'
  | 'plan'
  | 'question'
  | 'mcp'
  | 'other';

/** The glyph a call wears, by name: the app holds the icon each name draws. */
export type ChatToolIcon =
  | 'terminal'
  | 'file'
  | 'file-edit'
  | 'file-new'
  | 'search'
  | 'globe'
  | 'todo'
  | 'subagent'
  | 'plan'
  | 'question'
  | 'plug'
  | 'tool';

/**
 * Who defined the tools a call may come from: a coding agent's CLI (Claude
 * Code's `Bash`, `Read`, its MCP servers), or a bot, whose tools are a few
 * built-ins and Oppenheimer's own (`sessions_start`, `read_document`). It
 * decides only how a tool the table does not know is read.
 */
export type ChatToolOrigin = 'agent' | 'bot';

export interface ChatToolClass {
  kind: ChatToolKind;
  /** The chat item it becomes (`@oppenheimer/shared/schemas/chat-item`). */
  type: ChatToolItemType;
  icon: ChatToolIcon;
  /**
   * The tool in words, for a call the chat has no verb for: a bot's tool as
   * a phrase ("Read document"), a coding agent's as the CLI names it, an MCP
   * server's as `server · tool`, which a chat words with `humaniseToolName`.
   */
  label: string;
  /** What it acted on: a path, a command, a pattern, a URL, a query. */
  target: string | null;
  /** A web call that opens a page rather than searching for words. */
  opensPage: boolean;
}

/** The tools the chat knows, by the name each engine gives them. */
const KINDS: Record<string, ChatToolKind> = {
  Bash: 'command',
  BashOutput: 'command',
  KillShell: 'command',
  // A bot's command on a host, by the area-first name of #1352 and by the one the API gives it.
  hosts_run: 'command',
  run_command: 'command',
  Read: 'read',
  NotebookRead: 'read',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Write: 'write',
  Grep: 'search',
  Glob: 'search',
  LS: 'search',
  WebFetch: 'web',
  WebSearch: 'web',
  // The provider-run web search as the OpenAI engine names it.
  web_search: 'web',
  web_search_preview: 'web',
  // A bot's tool that opens a page.
  web_fetch: 'web',
  TodoWrite: 'todo',
  todo_write: 'todo',
  // Claude Code's task list, one task a call (`session-chat-tasks.ts` folds them).
  TaskCreate: 'todo',
  TaskUpdate: 'todo',
  TaskList: 'todo',
  TaskGet: 'todo',
  Task: 'agent',
  Agent: 'agent',
  // Codex's subagents, each a thread of its own.
  spawn_agent: 'agent',
  // A bot's subagents, run in parallel.
  delegate: 'agent',
  ExitPlanMode: 'plan',
  AskUserQuestion: 'question',
};

const PAGE_TOOLS: ReadonlySet<string> = new Set(['WebFetch', 'web_fetch']);

/** A web call that opens a page by its URL rather than searching for words. */
function opensPage(name: string): boolean {
  return PAGE_TOOLS.has(name);
}

const TYPES: Record<ChatToolKind, ChatToolItemType> = {
  command: 'command',
  read: 'file_read',
  edit: 'file_change',
  write: 'file_change',
  search: 'file_search',
  web: 'web_search',
  todo: 'todo_list',
  agent: 'subagent',
  plan: 'plan',
  question: 'question',
  mcp: 'mcp_tool_call',
  other: 'tool_call',
};

const ICONS: Record<ChatToolKind, ChatToolIcon> = {
  command: 'terminal',
  read: 'file',
  edit: 'file-edit',
  write: 'file-new',
  search: 'search',
  web: 'globe',
  todo: 'todo',
  agent: 'subagent',
  plan: 'plan',
  question: 'question',
  mcp: 'plug',
  other: 'tool',
};

/** The glyph a kind of call wears; a chat decides which of its groups wear one too. */
export function toolIcon(kind: ChatToolKind): ChatToolIcon {
  return ICONS[kind];
}

/** How an MCP tool's name reaches the chat: `mcp__<server>__<tool>`. */
const MCP_PREFIX = /^mcp__[^_]+(?:_[^_]+)*__/;
/** What some servers end a tool's name on, which says nothing of what it does (`tabs_context_mcp`). */
const MCP_SUFFIX = /_mcp$/;
/** Oppenheimer's own tool server: Claude Code calls a bot's tools `mcp__oppenheimer__<name>`. */
const OWN_SERVER = 'mcp__oppenheimer__';

/** Where each kind reads what it acted on, in order; the first text wins. */
const TARGET_FIELDS: Partial<Record<ChatToolKind, readonly string[]>> = {
  command: ['command', 'bash_id', 'shell_id'],
  search: ['pattern', 'path'],
  web: ['url', 'query'],
  agent: ['subagent_type', 'agent_type', 'description', 'task_name'],
};
const DEFAULT_TARGET_FIELDS = [
  'file_path',
  'notebook_path',
  'path',
  'url',
  'query',
  'command',
  'skill',
];

/** Where a coding agent's tool the table does not know names what it acted on: "WEB-214" for a connected app's issue. */
const UNKNOWN_TARGET_FIELDS = [...DEFAULT_TARGET_FIELDS, 'id', 'identifier', 'issue_id'];

const TARGET_MAX = 80;

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/**
 * A tool's name as words: the MCP prefix and suffix dropped, `snake_case`, `kebab-case`
 * and `camelCase` split, the first word capitalised ("read_document" and
 * "readDocument" are "Read document").
 */
export function humaniseToolName(name: string): string {
  const words = name
    .replace(MCP_PREFIX, '')
    .replace(MCP_SUFFIX, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((word) => (/^[A-Z0-9]+$/.test(word) && word.length > 1 ? word : word.toLowerCase()));
  const sentence = words.join(' ');
  return sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : name;
}

/** `mcp__<server>__<tool>`, split; the whole name as the tool when it is not one. */
export function mcpParts(name: string): { server: string; name: string } {
  const match = /^mcp__(.+?)__(.+)$/.exec(name);
  return match ? { server: match[1] ?? '', name: match[2] ?? name } : { server: '', name };
}

/** How claude.ai's own connectors are prefixed in a server's name (`claude_ai_Google_Drive`). */
const CONNECTOR_PREFIX = /^claude_ai_/;

/** The words a server's name is not read well by rule in: small ones inside it, and a brand's own case. */
const SERVER_WORDS: ReadonlyMap<string, string> = new Map([
  ['and', 'and'],
  ['for', 'for'],
  ['github', 'GitHub'],
  ['in', 'in'],
  ['of', 'of'],
  ['the', 'the'],
]);

/**
 * The connected app an MCP tool belongs to, as a name: `claude-in-chrome` is
 * "Claude in Chrome". None for a tool of no server.
 */
export function mcpServerLabel(toolName: string): string | null {
  const { server } = mcpParts(toolName);
  const words = server
    .replace(CONNECTOR_PREFIX, '')
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  const label = words.map(
    (word) => SERVER_WORDS.get(word) ?? word.charAt(0).toUpperCase() + word.slice(1),
  );
  return label.join(' ');
}

/**
 * The areas a bot's tools are named under since #1352 (`sessions_start`,
 * `mail_send`): its area first, then its verb. Each maps to how the area
 * reads when it is all the tool names ("Start session"); null leaves it out
 * when more words follow (`plan_create_task` is "Create task").
 */
const BOT_TOOL_AREAS: Readonly<Record<string, { alone: string; before: string | null }>> = {
  sessions: { alone: 'session', before: 'session' },
  hosts: { alone: 'host', before: 'host' },
  terminal: { alone: 'terminal', before: 'terminal' },
  watch: { alone: 'watch', before: null },
  artifact: { alone: 'artifact', before: 'artifact' },
  follow_up: { alone: 'follow-up', before: 'follow-up' },
  self: { alone: 'self', before: null },
  memory: { alone: 'memory', before: null },
  chat: { alone: 'chat', before: 'chat' },
  questions: { alone: 'questions', before: null },
  visual: { alone: 'visual', before: null },
  skills: { alone: 'skill', before: 'skill' },
  goal: { alone: 'goal', before: null },
  browser: { alone: 'browser', before: 'browser' },
  computer: { alone: 'computer', before: 'computer' },
  github: { alone: 'GitHub', before: 'GitHub' },
  plan: { alone: 'plan', before: null },
  mail: { alone: 'mail', before: 'mail' },
  whatsapp: { alone: 'WhatsApp', before: 'WhatsApp' },
  telegram: { alone: 'Telegram', before: 'Telegram' },
  bots: { alone: 'bot', before: 'bot' },
  automations: { alone: 'automation', before: 'automation' },
  routines: { alone: 'routine', before: 'routine' },
  loop: { alone: 'loop', before: 'loop' },
  web: { alone: 'web', before: null },
  places: { alone: 'place', before: 'place' },
  helpers: { alone: 'helpers', before: 'helpers' },
  image: { alone: 'image', before: 'image' },
  guide: { alone: 'guide', before: 'guide' },
  turn: { alone: 'turn', before: 'turn' },
};

/** The tools whose area-first name the rule would word badly, as the chat says them. */
const BOT_TOOL_WORDS: Readonly<Record<string, string>> = {
  watch_session: 'Watch session',
  watch_stop: 'Stop watching',
  watch_list: 'List watches',
  watch_wait: 'Wait for session',
  hosts_run: 'Run command',
  hosts_settings: 'Host settings',
  terminal_type: 'Type in terminal',
  browser_act: 'Use browser',
  browser_submit: 'Submit in browser',
  computer_act: 'Use computer',
  memory_remember: 'Remember',
  memory_forget: 'Forget',
  memory_recall: 'Recall',
  chat_react: 'React',
  chat_search: 'Search chat',
  turn_quiet: 'Stay quiet',
  image_view: 'View image',
  web_fetch: 'Fetch page',
  web_show_image: 'Show image',
  places_details: 'Place details',
  automations_run_history: 'Automation run history',
  github_comment_on_issue: 'Comment on GitHub issue',
  github_comment_on_pull_request: 'Comment on GitHub pull request',
};

/** The verbs after which an area alone keeps its plural: "List sessions", not "List session". */
const PLURAL_VERBS = new Set(['list', 'search']);

/**
 * A bot's tool's name as words, its verb first: `sessions_start` is "Start
 * session", `github_get_pull_request` "Get GitHub pull request". A name not
 * under an area reads as `humaniseToolName` reads it.
 */
export function humaniseBotToolName(name: string): string {
  const bare = name.replace(MCP_PREFIX, '');
  const fixed = Object.hasOwn(BOT_TOOL_WORDS, bare) ? BOT_TOOL_WORDS[bare] : undefined;
  if (fixed) return fixed;
  const area = Object.keys(BOT_TOOL_AREAS).find((each) => bare.startsWith(`${each}_`));
  if (!area) return humaniseToolName(name);
  const [verb = '', ...rest] = bare.slice(area.length + 1).split('_');
  const words = BOT_TOOL_AREAS[area] as { alone: string; before: string | null };
  let object = words.alone;
  if (rest.length > 0) object = [words.before, ...rest].filter(Boolean).join(' ');
  else if (PLURAL_VERBS.has(verb)) object = area.replaceAll('_', ' ');
  const sentence = [verb, object].filter(Boolean).join(' ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/** A text's first line, cut short, for a line that says what a call was pointed at. */
export function toolLine(text: string): string {
  const line = text.trim().split('\n')[0] ?? '';
  return line.length > TARGET_MAX ? `${line.slice(0, TARGET_MAX)}…` : line;
}

/**
 * The first of `keys` the input holds as text, as it was given; none when it
 * holds none of them. Every target and every field a chat reads off a
 * call's input goes through here.
 */
export function fieldOf(
  input: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = textOf(input[key]);
    if (value) return value;
  }
  return null;
}

/** The program and arguments a call ran (`argv`), as the line a person would type; none when it holds no such list. */
function argvLine(input: Readonly<Record<string, unknown>>): string | null {
  const { argv } = input;
  if (!Array.isArray(argv)) return null;
  const words = argv.filter((word): word is string => typeof word === 'string');
  return words.length > 0 ? commandLine(words) : null;
}

/** What a call to a tool the table knows was pointed at: its kind's fields, a command by its `argv` when it has one. */
function knownTarget(kind: ChatToolKind, input: Readonly<Record<string, unknown>>): string | null {
  const argv = kind === 'command' ? argvLine(input) : null;
  return argv ?? fieldOf(input, TARGET_FIELDS[kind] ?? DEFAULT_TARGET_FIELDS);
}

/** Whether a call searches the web for words, rather than opening a page. */
export const isWebSearch = (call: Pick<ChatToolClass, 'kind' | 'opensPage'>): boolean =>
  call.kind === 'web' && !call.opensPage;

/**
 * A page's address as a line reads it: without the protocol and `www.`,
 * which say nothing of where it is.
 */
export function pageAddress(url: string): string {
  return url.replace(/^(https?:\/\/)?(www\.)?/i, '').replace(/\/$/, '');
}

/** The first text a call was given, whichever field it is in. */
function firstText(input: Readonly<Record<string, unknown>>): string | null {
  return Object.values(input).map(textOf).find(Boolean) ?? null;
}

/**
 * How each origin reads a name: the key the table is looked up by, the kind
 * of a tool the table does not know, what such a tool was pointed at, and a
 * tool's name in words. A coding agent's unknown tool is an MCP server's when
 * its name says so, else one of the CLI's, aimed at a known field and named
 * as the CLI names it. A bot's tools come through Oppenheimer's own server
 * (`mcp__oppenheimer__<name>`, under Claude) or bare (under OpenAI): its
 * unknown tool is one of ours, aimed at the first text it was given and
 * named in words.
 */
interface OriginPolicy {
  key: (name: string) => string;
  unknownKind: (name: string) => 'mcp' | 'other';
  unknownTarget: (input: Readonly<Record<string, unknown>>) => string | null;
  label: (name: string) => string;
}

const ORIGINS: Record<ChatToolOrigin, OriginPolicy> = {
  agent: {
    key: (name) => name,
    unknownKind: (name) => (name.startsWith('mcp__') ? 'mcp' : 'other'),
    unknownTarget: (input) => fieldOf(input, UNKNOWN_TARGET_FIELDS),
    label: (name) => name.replace(/^mcp__/, '').replaceAll('__', ' · '),
  },
  bot: {
    key: (name) => (name.startsWith(OWN_SERVER) ? name.slice(OWN_SERVER.length) : name),
    unknownKind: (name) =>
      name.startsWith('mcp__') && !name.startsWith(OWN_SERVER) ? 'mcp' : 'other',
    unknownTarget: firstText,
    label: humaniseBotToolName,
  },
};

/**
 * What a call is, read off its tool's name and its input: the table's kind
 * and that kind's target fields for a tool it knows, the origin's reading
 * (`ORIGINS`) for one it does not.
 */
export function classifyTool(
  name: string,
  input: Readonly<Record<string, unknown>>,
  origin: ChatToolOrigin,
): ChatToolClass {
  const policy = ORIGINS[origin];
  const key = policy.key(name);
  const known = KINDS[key];
  const kind = known ?? policy.unknownKind(name);
  return {
    kind,
    type: TYPES[kind],
    icon: ICONS[kind],
    label: policy.label(name),
    target: known === undefined ? policy.unknownTarget(input) : knownTarget(known, input),
    opensPage: opensPage(key),
  };
}

const TODO_STATUSES: ReadonlySet<unknown> = new Set(['pending', 'in_progress', 'completed']);

/**
 * The task list a to-do call wrote (`TodoWrite`'s `todos`, in both chats),
 * each item's words trimmed and an item with none left out; a status it does
 * not know reads as pending. Empty when the input holds no list.
 */
export function todosOf(value: unknown): ChatItemTodo[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): ChatItemTodo[] => {
    if (typeof raw !== 'object' || raw === null) return [];
    const row = raw as Record<string, unknown>;
    const text = typeof row.content === 'string' ? row.content.trim() : '';
    if (!text) return [];
    const status = TODO_STATUSES.has(row.status)
      ? (row.status as ChatItemTodo['status'])
      : 'pending';
    return [{ text, status }];
  });
}
