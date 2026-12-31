import {
  type BotMessageEntity,
  type BotToolStep,
  botSubagentFailure,
  firstLine,
  stepFailure,
  type ToolAction,
  toolAction,
  wasAsked,
} from '@oppenheimer/frontend-consumer';
import { webSearchWords } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';
import { approvalLineKey } from '../../../../lib/approval-event';
import { causeText } from '../../../../lib/cause-text';
import { routineEventText } from '../../../../lib/routine-event';
import { askedWords } from '../../../../lib/tool-activity';
import { formEventText } from './form-event';
import { questionEventText } from './question-event';

/**
 * Export (Settings → Profile): a bot's whole chat as a Markdown file, built
 * a message at a time as the export streams in. The header is the bot's name
 * and when it was exported; each message is a piece of its own under who
 * wrote it (you, the bot, or Oppenheimer for an event line) and when, the
 * bot's tool activity condensed to one line per call in the words the chat
 * uses. Every word is the caller's `t`, and every time its `formatTime`, so
 * the file reads in the reader's language and time zone. The pieces, joined
 * after the header, are the file.
 */
export interface ChatExportWords {
  botName: string;
  formatTime: (date: Date) => string;
  /** An instant days away, when only its date matters. */
  formatDay: (date: Date) => string;
  t: TFunction;
}

/** The words and what they acted on, its first line only: each call is one item of the file's list. */
function onOneLine(words: string, target: string | undefined): string {
  return [words, firstLine(target ?? null)].filter(Boolean).join(' ');
}

function searchedFor(query: string | undefined, t: TFunction): string {
  const { key, values } = webSearchWords(query, 'done');
  return t(key, values);
}

/** What a call that is only on a card asked to do. */
function askedOf(step: BotToolStep, action: ToolAction, t: TFunction): string {
  const { key, values } = askedWords(step, action);
  const target = action.kind === 'page' ? action.address : undefined;
  return onOneLine(t(key, values), action.kind === 'command' ? action.command : target);
}

/** A call in the words the chat's trace has for its kind. */
function saidOf(action: ToolAction, t: TFunction): string {
  switch (action.kind) {
    case 'search':
      return searchedFor(action.query, t);
    case 'page':
      return onOneLine(t('common.chat.tools.done.page'), action.address);
    case 'command':
      return onOneLine(t('common.chat.tools.done.command'), action.command);
    case 'plan':
      return t('common.chat.tools.done.plan');
    case 'delegate':
      return t('common.chat.tools.group.agents', { count: action.tasks });
    case 'tool':
      return onOneLine(action.label, action.target);
  }
}

/** Why a call did not go through: a rate limit, with when it lifts, or a failure; null when it did. */
function markOf(
  step: BotToolStep,
  { formatTime, formatDay, t }: Omit<ChatExportWords, 'botName'>,
): string | null {
  if (step.rateLimit) {
    return t('bots.chat.activity.stepLimited', {
      system: step.rateLimit.system,
      time: formatTime(step.rateLimit.resetAt),
    });
  }
  const failure = stepFailure(step);
  if (!failure) return null;
  const why = causeText(failure, t, { time: formatTime, day: formatDay });
  return [t('common.chat.tools.failed'), why].filter(Boolean).join(': ');
}

/**
 * One call, as the chat's trace says it, marked when it failed or when a
 * system's rate limit stopped it (a wait, with its time); a `delegate` call
 * with a line under it per subagent, how it ended and why when it failed.
 */
function stepLine(step: BotToolStep, words: Omit<ChatExportWords, 'botName'>): string {
  const { t } = words;
  const children = (step.subagents ?? []).map((run) => {
    const failure = botSubagentFailure(run);
    const why = failure && causeText(failure, t, { time: words.formatTime, day: words.formatDay });
    const ended = [t(`bots.chat.activity.subagent.${run.status}`), why].filter(Boolean).join(': ');
    return `\n  - ${run.task} (${ended})`;
  });
  const mark = markOf(step, words);
  const action = toolAction(step);
  const said = wasAsked(step) ? askedOf(step, action, t) : saidOf(action, t);
  return `- ${said}${mark ? ` (${mark})` : ''}${children.join('')}`;
}

/** Who said it: you, the bot, another bot that messaged or answered it, or Oppenheimer. */
function author(message: BotMessageEntity, botName: string, t: TFunction): string {
  if (message.role === 'user') return t('bots.settings.profile.you');
  const { event } = message;
  if (event?.kind === 'bot_message' || event?.kind === 'bot_reply') return event.fromBotName;
  if (message.role === 'event') return t('bots.settings.profile.oppenheimer');
  return botName;
}

function body(message: BotMessageEntity, words: Omit<ChatExportWords, 'botName'>): string {
  const { t } = words;
  if (message.role === 'activity') {
    return message.steps.map((step) => stepLine(step, words)).join('\n');
  }
  const { event } = message;
  if (message.role === 'event' && event?.kind === 'routine') return routineEventText(event, t);
  if (message.role === 'event' && event?.kind === 'approval') {
    const line = t(`bots.chat.event.${approvalLineKey(event)}`, { summary: event.summary });
    const why = causeText(event, t, { time: words.formatTime, day: words.formatDay });
    return why ? `${line}\n${why}` : line;
  }
  if (message.role === 'event' && event?.kind === 'question') return questionEventText(event, t);
  if (message.role === 'event' && event?.kind === 'form') return formEventText(event, t);
  if (message.role === 'event' && event?.kind === 'dream') {
    return t(`bots.chat.event.dream.${event.activity}`, {
      before: event.factsBefore,
      after: event.factsAfter,
    });
  }
  if (message.role === 'event' && event?.kind === 'compaction') {
    return t('bots.chat.event.compaction', {
      before: event.tokensBefore,
      after: event.tokensAfter,
    });
  }
  return message.content.trim();
}

/** The file's opening: the bot's name and when it was exported. */
export function chatExportHeader({ botName, formatTime, t }: ChatExportWords, exportedAt: Date) {
  return `# ${botName}\n\n_${t('bots.settings.profile.exportedAt', { date: formatTime(exportedAt) })}_\n`;
}

/** One message's piece of the file, after a blank line; empty for a message with nothing to say. */
export function chatExportChunk(
  message: BotMessageEntity,
  { botName, formatTime, formatDay, t }: ChatExportWords,
): string {
  const text = body(message, { formatTime, formatDay, t });
  if (!text) return '';
  return `\n**${author(message, botName, t)}** · ${formatTime(message.createdAt)}\n\n${text}\n`;
}

/** `<bot-name>-chat-<yyyy-mm-dd>.md`: the name as a slug, the day in the reader's time zone. */
export function chatExportFilename(botName: string, day: Date): string {
  const slug =
    botName
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'bot';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${slug}-chat-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}.md`;
}
