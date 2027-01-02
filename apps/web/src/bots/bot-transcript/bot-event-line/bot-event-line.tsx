import { TraceEvent } from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import {
  type BotMessageEntity,
  type DrawnEventKind,
  isDrawnEvent,
} from '@oppenheimer/frontend-consumer';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { ApprovalEventLine } from '../approval-event-line';
import { CheckBackEventLine } from './check-back-event-line';
import { DreamEventLine } from './dream-event-line';
import { FormEventLine } from './form-event-line';
import { GithubAskEventLine } from './github-ask-event-line';
import { GoalEventLine } from './goal-event-line';
import { JobEventLine } from './job-event-line';
import { LoopEventLine } from './loop-event-line';
import { PeerEventLine } from './peer-event-line';
import { PullRequestEventLine } from './pull-request-event-line';
import { QuestionEventLine } from './question-event-line';
import { RoutineEventLine } from './routine-event-line';
import { SessionEventLine } from './session-event-line';
import { TaskEventLine } from './task-event-line';

interface EventLineProps<Kind extends DrawnEventKind> {
  event: Extract<BotMessageEvent, { kind: Kind }>;
  message: BotMessageEntity;
  action?: ReactNode;
}

/**
 * How each kind of event is drawn, one entry per kind, so a new kind is a
 * row here (the compiler asks for it) and a component of its own, not
 * another branch.
 */
const EVENT_LINES: {
  [Kind in DrawnEventKind]: (props: EventLineProps<Kind>) => ReactNode;
} = {
  approval: ({ event }) => <ApprovalEventLine event={event} />,
  question: ({ event }) => <QuestionEventLine event={event} />,
  form: ({ event }) => <FormEventLine event={event} />,
  routine: ({ event, action }) => <RoutineEventLine event={event} action={action} />,
  bot_message: ({ event, message }) => (
    <PeerEventLine event={event} messageId={message.id} content={message.content} />
  ),
  bot_reply: ({ event, message }) => (
    <PeerEventLine event={event} messageId={message.id} content={message.content} />
  ),
  session: ({ event }) => <SessionEventLine event={event} />,
  pull_request: ({ event }) => <PullRequestEventLine event={event} />,
  github_ask: ({ event }) => <GithubAskEventLine event={event} />,
  task: ({ event }) => <TaskEventLine event={event} />,
  goal: ({ event }) => <GoalEventLine event={event} />,
  loop: ({ event }) => <LoopEventLine event={event} />,
  check_back: ({ event }) => <CheckBackEventLine event={event} />,
  dream: ({ event }) => <DreamEventLine event={event} />,
  job: ({ event }) => <JobEventLine event={event} />,
};

/**
 * What Oppenheimer told the bot, in the chat, drawn by its kind
 * (`EVENT_LINES`): a decided approval or card of questions, a routine's activity that needs you, another bot's
 * message or answer, a followed session, pull request or project's task that woke it, your ask of it on
 * GitHub, the bot's own goal
 * going on or ending, a run of its loop or how the loop ended, a look it asked
 * for with `check_back`, a dream of its memory, a job of its that ended.
 * Read from the event's
 * own fields, never its words, which are the bot's. Never a bubble from you:
 * you did not write it. An event this client cannot read is its first line.
 */
export function BotEventLine({
  message,
  action,
}: {
  message: BotMessageEntity;
  action?: ReactNode;
}) {
  const { event } = message;
  if (!event) {
    return <TraceEvent icon={<Info />} title={message.content.split('\n')[0]} />;
  }
  if (!isDrawnEvent(event)) return null;
  const draw = EVENT_LINES[event.kind] as (props: EventLineProps<DrawnEventKind>) => ReactNode;
  return draw({ event, message, action });
}
