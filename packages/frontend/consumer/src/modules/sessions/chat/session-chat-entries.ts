import { chatImageRefSchema } from '@oppenheimer/shared/protocol';
import { classifyTool, fieldOf, todosOf } from '../../chat/chat-tools';
import { isHostWake, typedPrompt, withoutReminders } from './session-chat-prompt';
import { taskChangeOf } from './session-chat-tasks';
import type {
  ChatAskedImage,
  ChatFileEdit,
  ChatPrompt,
  ChatQuestion,
  ChatStep,
  ChatToolCall,
  ChatTranscriptImage,
} from './session-chat-types';
import { taskStatusOf } from './task-status';
import { date, type Loose, record, text } from './transcript-values';

/**
 * What one transcript entry is, for the turn loop: a prompt the person typed
 * (it opens a turn), the agent's steps, tool results to pair with their
 * calls, or nothing the chat shows. Pure: one entry in, one reading out.
 */
type Reading =
  | { kind: 'prompt'; prompt: ChatPrompt }
  | {
      kind: 'steps';
      /** The transcript line's own id. */
      id: string;
      steps: ChatStep[];
      model: string | null;
      at: Date | null;
      /** Claude Code wrote it as it was opened again: the process that ran the turn is gone. */
      reopened?: boolean;
      contextTokens?: number | null;
      /** The API message the line is part of: Claude Code writes one line per block. */
      messageId?: string | null;
      /** The message's output tokens as they stood at this line: a later line of it has more. */
      outputTokens?: number | null;
    }
  | {
      kind: 'results';
      id: string;
      results: ChatResult[];
      at: Date | null;
      /** The person stopped the turn on these. */
      interrupted: boolean;
    }
  /**
   * A command the CLI answered itself (`/cost`): its output ends the turn it
   * opened, and is a step of it when it printed something.
   */
  | { kind: 'answered'; at: Date | null; output: Extract<ChatStep, { kind: 'output' }> | null }
  /**
   * The host woke the agent (`isHostWake`): nothing to show, but the agent is
   * at work again from here, as after a prompt.
   */
  | { kind: 'woken'; at: Date | null }
  | null;

interface ChatResult {
  toolUseId: string;
  failed: boolean;
  output: string | null;
  images: ChatTranscriptImage[] | null;
  truncated: boolean;
}

/** The lines of a slash command the CLI answered itself: the command, then what it printed. */
const COMMAND_LINE = /^<(?:command-|local-command-std)/;

/**
 * A `system` line with its text as a message, the shape a host sends it in.
 * A cloud session's lines come as Claude Code wrote them, with the text on the
 * line itself.
 */
function withMessage(entry: Loose | null): Loose | null {
  if (entry?.type !== 'system' || entry.message) return entry;
  const content = text(entry.content);
  if (content && entry.subtype === 'local_command' && COMMAND_LINE.test(content)) {
    return { ...entry, type: 'user', message: { role: 'user', content } };
  }
  return { ...entry, message: { role: 'system', content } };
}

export function classify(value: unknown, index: number, sidechain = false): Reading {
  const entry = withMessage(record(value));
  const message = record(entry?.message);
  // A subagent's lines are its own conversation, read apart (`session-chat-subagents.ts`).
  if (!entry || !message || (entry.isSidechain === true) !== sidechain) return null;
  const id = text(entry.uuid) ?? `entry-${index}`;
  const at = date(entry.timestamp);
  const content = message.content;

  if (entry.type === 'assistant') {
    if (!Array.isArray(content)) return null;
    const steps = content.flatMap((raw, position) => {
      const step = stepOf(record(raw), `${id}:${position}`, at);
      return step ? [step] : [];
    });
    return {
      kind: 'steps',
      id,
      steps,
      model: modelOf(message.model),
      at,
      contextTokens: contextOf(message.usage),
      messageId: text(message.id),
      outputTokens: outputOf(message.usage),
    };
  }
  if (entry.type === 'system') {
    const recap = entry.subtype === 'away_summary' ? text(content) : null;
    if (!recap) return null;
    return { kind: 'steps', id, steps: [{ kind: 'recap', id, at, text: recap }], model: null, at };
  }
  if (entry.type !== 'user') return null;
  if (entry.isCompactSummary === true) {
    return {
      kind: 'steps',
      id,
      steps: [{ kind: 'notice', id, at, notice: 'compacted' }],
      model: null,
      at,
    };
  }
  const blocks = Array.isArray(content) ? content.map(record) : [];
  // A tool's result rides a user line: it is the agent's turn, not the person's.
  const results = blocks.flatMap((block): ChatResult[] =>
    block?.type === 'tool_result'
      ? [
          {
            toolUseId: String(block.tool_use_id),
            failed: block.is_error === true,
            output: text(block.content),
            images: Array.isArray(block.images)
              ? block.images.map((image) => imageOf(record(image), entry))
              : null,
            truncated: block.truncated === true,
          },
        ]
      : [],
  );
  if (results.length > 0) {
    // Qwen Code's stop is on the result of the call it cut, not a line after it.
    const interrupted = blocks.some(
      (block) => block?.type === 'text' && text(block.text)?.startsWith(INTERRUPTED) === true,
    );
    return { kind: 'results', id, results, at, interrupted };
  }
  if (entry.isMeta === true) return null;
  if (typeof content === 'string' && LOCAL_COMMAND.test(content)) {
    return { kind: 'answered', at, output: localOutput(content, id, at) };
  }
  const said = withoutReminders(
    typeof content === 'string'
      ? content
      : blocks
          .filter((block) => block?.type === 'text')
          .map((block) => String(block?.text ?? ''))
          .join('\n'),
  );
  const reopened = entry.queueTranscriptOnly === true;
  const system = systemSteps(said, id, at, !reopened);
  if (system) return { kind: 'steps', id, steps: system, model: null, at, reopened };
  if (isHostWake(said)) return { kind: 'woken', at };
  const typed = typedPrompt(said);
  if (typed === null) return null;
  const files = blocks.filter(
    (block) => block?.type === 'image' || block?.type === 'document',
  ).length;
  const images = blocks.flatMap((block) =>
    block?.type === 'image' ? [imageOf(block, entry)] : [],
  );
  return { kind: 'prompt', prompt: { id, text: typed, files, images, at } };
}

/** How the note written when the person stops a turn starts. */
const INTERRUPTED = '[Request interrupted';

const LOCAL_COMMAND = /^\s*<local-command-std(?:out|err)>/;
const LOCAL_OUTPUT =
  /<local-command-std(out|err)>([\s\S]*?)(?:<\/local-command-std(?:out|err)>|$)/g;
/** A control sequence (a colour, a cursor move) or an OSC string (a link, a title). */
const ANSI =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the escapes are what it removes
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

/** A command's output as the terminal printed it, with its escapes and carriage returns removed. */
function plainOutput(raw: string): string {
  return raw
    .replace(ANSI, '')
    .replace(/\r(?!\n)/g, '')
    .replace(/\r\n/g, '\n');
}

/**
 * The step a `<local-command-stdout>` line stands for: what the command
 * printed, or none when it printed nothing (`/clear`, a setting changed in a
 * picker). The host may have cut the line, losing its closing tag.
 */
function localOutput(
  content: string,
  id: string,
  at: Date | null,
): Extract<ChatStep, { kind: 'output' }> | null {
  let failed = false;
  const parts: string[] = [];
  for (const [, stream, body = ''] of content.matchAll(LOCAL_OUTPUT)) {
    if (stream === 'err') failed = true;
    parts.push(body);
  }
  const output = plainOutput(parts.join('\n')).replace(/^\n+|\s+$/g, '');
  if (output.trim() === '') return null;
  return { kind: 'output', id, at, text: output, failed };
}

/** The media types an image's preview may come as: what an `img` shows and never runs. */
const IMAGE_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

/** An image block of `entry`: the preview it carries, or else where to ask for it. */
function imageOf(block: Loose | null, entry: Loose): ChatTranscriptImage {
  const src = previewOf(block);
  return { src, asked: src === null ? askedOf(block, entry) : null };
}

/**
 * An image block's preview, as a `data:` URL, read off Claude's own shape
 * (`source: { type: 'base64', media_type, data }`); none for a block the
 * host only named, or whose source is not base64 of a known image type.
 */
function previewOf(block: Loose | null): string | null {
  const source = record(block?.source);
  const type = text(source?.media_type);
  const data = text(source?.data);
  if (source?.type !== 'base64' || !type || !IMAGE_TYPES.has(type) || !data) return null;
  if (!/^[A-Za-z0-9+/]+=*$/.test(data)) return null;
  return `data:${type};base64,${data}`;
}

/** Where to ask for the image a block names (`ref`): a subagent's line is in a transcript of its own. */
function askedOf(block: Loose | null, entry: Loose): ChatAskedImage | null {
  const agentId = entry.isSidechain === true ? text(entry.agentId) : null;
  const ref = chatImageRefSchema.safeParse({
    ...record(block?.ref),
    ...(agentId === null ? {} : { agentId }),
  });
  if (!ref.success) return null;
  const { at, index } = ref.data;
  return { id: [text(entry.uuid), agentId, at, index].join(':'), ref: ref.data };
}

function stepOf(block: Loose | null, id: string, at: Date | null): ChatStep | null {
  if (block?.type === 'text' && text(block.text)) {
    return { kind: 'reply', id, at, text: String(block.text), truncated: block.truncated === true };
  }
  if (block?.type === 'thinking' && text(block.thinking)) {
    if (block.note === true) {
      const words = String(block.thinking);
      return {
        kind: 'reply',
        id,
        at,
        text: words,
        truncated: block.truncated === true,
        note: true,
      };
    }
    return { kind: 'thinking', id, at, text: String(block.thinking) };
  }
  if (block?.type === 'tool_use')
    return { kind: 'tool', id, at, call: { ...toolCall(block), startedAt: at } };
  return null;
}

const TASK_NOTIFICATION = /<task-notification>([\s\S]*?)<\/task-notification>/g;
const TASK_STATUS = /<status>([\s\S]*?)<\/status>/;
const TASK_SUMMARY = /<summary>([\s\S]*?)<\/summary>/;

/**
 * The steps a user line stands for when the CLI wrote it and nobody typed
 * it, or `null` for every other line. The note Claude Code writes when the
 * person stops a turn is a notice. The `<task-notification>` blocks it
 * writes when a background command or subagent ends are a step each, read off
 * their `<status>` and `<summary>`. The agent picks the result up unless the
 * line was not `handedOn` to it.
 */
function systemSteps(
  raw: string,
  id: string,
  at: Date | null,
  handedOn: boolean,
): ChatStep[] | null {
  const value = raw.trimStart();
  if (value.startsWith(INTERRUPTED)) {
    return [{ kind: 'notice', id, at, notice: 'interrupted' }];
  }
  if (!value.startsWith('<task-notification>')) return null;
  return [...value.matchAll(TASK_NOTIFICATION)].map(([, body = ''], position) => {
    const status = taskStatusOf(TASK_STATUS.exec(body)?.[1]?.trim() ?? '');
    return {
      kind: 'task',
      id: `${id}:${position}`,
      at,
      status,
      summary: TASK_SUMMARY.exec(body)?.[1]?.trim() || null,
      // A host from before the flag says it by the status alone.
      wakes: handedOn && status !== 'stopped',
    };
  });
}

/**
 * The model an answer names, as the agent wrote it; none for Claude Code's
 * `<synthetic>`, the name it gives a line it wrote itself (an API error, a
 * stop), which is no model the agent moved to.
 */
export function modelOf(value: unknown): string | null {
  const model = text(value);
  return model && !model.startsWith('<') ? model : null;
}

/** The list a call carries: none yet for one task's change, the whole list for a todo call. */
function todosHeld(
  kind: ChatToolCall['kind'],
  task: ChatToolCall['task'],
  input: Loose,
): ChatToolCall['todos'] {
  if (task) return [];
  return kind === 'todo' ? todosOf(input.todos) : null;
}

function toolCall(block: Loose): ChatToolCall {
  const name = text(block.name) ?? 'tool';
  const input = record(block.input) ?? {};
  const { kind, label, target, opensPage } = classifyTool(name, input, 'agent');
  const edits = kind === 'edit' || kind === 'write' ? editsOf(name, input) : null;
  const task = taskChangeOf(name, input);
  return {
    id: text(block.id) ?? name,
    name,
    kind,
    label,
    target,
    opensPage,
    description: fieldOf(input, ['description', 'prompt', 'message']),
    status: 'running',
    output: null,
    diff: edits ? diffOf(edits) : null,
    edits,
    editsTruncated: block.truncated === true,
    todos: todosHeld(kind, task, input),
    task,
    plan: kind === 'plan' ? fieldOf(input, ['plan']) : null,
    questions: kind === 'question' ? questionsOf(input.questions) : null,
    dialog: kind === 'question' ? text(input.dialog) : null,
    answers: null,
    images: null,
    truncated: block.truncated === true,
    startedAt: null,
    finishedAt: null,
    subagent: null,
  };
}

/**
 * The tokens an answer's context held, off its `usage`: what it was sent,
 * whether read from the cache or written to it. Its output is left out, as
 * Claude Code's own count leaves it out.
 */
function contextOf(value: unknown): number | null {
  const usage = record(value);
  if (!usage) return null;
  const count = (key: string) => {
    const n = usage[key];
    return typeof n === 'number' && Number.isFinite(n) ? n : 0;
  };
  const total =
    count('input_tokens') + count('cache_creation_input_tokens') + count('cache_read_input_tokens');
  return total > 0 ? total : null;
}

/** The tokens an answer wrote, off its `usage`. */
function outputOf(value: unknown): number | null {
  const n = record(value)?.output_tokens;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/** A text's lines; the newline a file ends on closes its last line and starts none. */
const lines = (value: unknown): number =>
  typeof value === 'string' && value.length > 0 ? value.replace(/\n$/, '').split('\n').length : 0;

/**
 * What an edit or a write put in the file, one pair per replacement: the one
 * reading of a tool's old and new text, which the counts and the viewer share.
 */
function editsOf(name: string, input: Loose): ChatFileEdit[] {
  if (name === 'Write') return [{ before: '', after: text(input.content) ?? '' }];
  const edits = Array.isArray(input.edits) ? input.edits.map(record) : [input];
  return edits.map((edit) => ({
    before: text(edit?.old_string) ?? '',
    after: text(edit?.new_string ?? edit?.new_source) ?? '',
  }));
}

function diffOf(edits: readonly ChatFileEdit[]): { additions: number; deletions: number } {
  return edits.reduce(
    (sum, edit) => ({
      additions: sum.additions + lines(edit.after),
      deletions: sum.deletions + lines(edit.before),
    }),
    { additions: 0, deletions: 0 },
  );
}

function questionsOf(value: unknown): ChatQuestion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const entry = record(raw);
    const question = text(entry?.question);
    if (!question) return [];
    const options = (Array.isArray(entry?.options) ? entry.options : []).flatMap((rawOption) => {
      const option = record(rawOption);
      const label = text(option?.label);
      return label ? [{ label, description: text(option?.description) }] : [];
    });
    return [
      { header: text(entry?.header), question, multiSelect: entry?.multiSelect === true, options },
    ];
  });
}

/** A tool's result read as JSON, or none when it is not (or was cut short). */
function parsed(output: string): Loose | null {
  try {
    return record(JSON.parse(output));
  } catch {
    return null;
  }
}

/**
 * The answers in an `AskUserQuestion` result: Claude Code words them as
 * `"<question>"="<answer>"` pairs, several picks joined by commas. A
 * question with a quote in it can defeat this; it is then left out. An agent
 * that keeps its answers as data (Qwen) has them as `{"answers": {"<question>":
 * "<answer>"}}`, as its host's reader words them.
 */
export function answersOf(output: string | null): Record<string, string> {
  const answers: Record<string, string> = {};
  const kept = output?.startsWith('{"answers":') ? record(parsed(output)?.answers) : null;
  if (kept) {
    for (const [question, answer] of Object.entries(kept)) {
      if (typeof answer === 'string') answers[question] = answer;
    }
    return answers;
  }
  for (const match of (output ?? '').matchAll(/"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/g)) {
    const [, question, answer] = match;
    if (question !== undefined && answer !== undefined) answers[question] = answer;
  }
  return answers;
}
