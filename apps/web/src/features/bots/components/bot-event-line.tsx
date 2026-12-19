import { TranscriptDivider } from '@oppenheimer/design-system-web';
import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { ApprovalEventLine } from '@/features/bots/components/approval-event-line';
import { CheckBackEventLine } from '@/features/bots/components/check-back-event-line';
import { DreamEventLine } from '@/features/bots/components/dream-event-line';
import { FormEventLine } from '@/features/bots/components/form-event-line';
import { GithubAskEventLine } from '@/features/bots/components/github-ask-event-line';
import { GoalEventLine } from '@/features/bots/components/goal-event-line';
import { JobEventLine } from '@/features/bots/components/job-event-line';
import { LoopEventLine } from '@/features/bots/components/loop-event-line';
import { PeerEventCard } from '@/features/bots/components/peer-event-card';
import { PullRequestEventLine } from '@/features/bots/components/pull-request-event-line';
import { QuestionEventLine } from '@/features/bots/components/question-event-line';
import { RoutineEventLine } from '@/features/bots/components/routine-event-line';
import { SessionEventLine } from '@/features/bots/components/session-event-line';
import { TaskEventLine } from '@/features/bots/components/task-event-line';
import { type DrawnEventKind, isDrawnEvent } from '@/features/bots/lib/chat-turns';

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
    <PeerEventCard event={event} messageId={message.id} content={message.content} />
  ),
  bot_reply: ({ event, message }) => (
    <PeerEventCard event={event} messageId={message.id} content={message.content} />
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
    return <TranscriptDivider>{message.content.split('\n')[0]}</TranscriptDivider>;
  }
  if (!isDrawnEvent(event)) return null;
  const draw = EVENT_LINES[event.kind] as (props: EventLineProps<DrawnEventKind>) => ReactNode;
  return draw({ event, message, action });
}
