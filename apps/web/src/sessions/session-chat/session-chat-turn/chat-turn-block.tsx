import {
  ChatMarker,
  ProposedPlanCard,
  Trace,
  TraceNote,
  TraceStep,
} from '@oppenheimer/design-system-web';
import {
  Archive,
  ArrowRightLeft,
  Brain,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleStop,
} from '@oppenheimer/design-system-web/icons';
import {
  type ChatBlock,
  type ChatTaskStatus,
  modelName,
  planParts,
} from '@oppenheimer/frontend-consumer';
import { Markdown, MarkdownLine, Visual } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ChatChanges } from './chat-changes';
import { ChatCommandOutput } from './chat-command-output';
import { ChatQuestionRecord } from './chat-question-record';
import { ChatRecap } from './chat-recap';
import { ChatReplyText } from './chat-reply-text';
import { ChatSharedFileCard } from './chat-shared-file-card';
import { ChatSubagents } from './chat-subagents/chat-subagents';
import { ChatToolGroup } from './chat-tool-group/chat-tool-group';

const TASK_ICONS: Record<ChatTaskStatus, ReactNode> = {
  completed: <CircleCheck />,
  failed: <CircleAlert />,
  killed: <CircleStop />,
  stopped: <CircleDashed />,
  unknown: <CircleDashed />,
};

/**
 * One block of an agent's turn, drawn as what it is: words as markdown, a
 * plan, what it asked and the files changed as cards, what a slash command
 * printed in the terminal's font, thinking as a fold that is open while it is
 * what the agent is doing, calls as a group (the ones that only looked around as an Explored
 * one), the subagents a call started as rows that open to their own work,
 * a stop, a compaction, a move to another model, a recap or a background
 * task that ended as a note, each the same small marker.
 * `live` says the turn is still at work, and with `last` that this is where:
 * calls made together may be split over blocks, so each says for itself
 * whether it still runs.
 */
export function ChatTurnBlock({
  block,
  live,
  last,
}: {
  block: ChatBlock;
  live: boolean;
  last: boolean;
}) {
  const { t } = useTranslation();
  switch (block.kind) {
    case 'reply':
      return <ChatReplyText text={block.text} />;
    case 'plan': {
      const { title, body } = planParts(block.call.plan ?? '');
      return (
        <ProposedPlanCard
          title={title ? <MarkdownLine source={`# ${title}`} /> : null}
          labels={{
            badge: t('sessions.chat.planCard.badge'),
            more: t('sessions.chat.planCard.more'),
            less: t('sessions.chat.planCard.less'),
          }}
          collapsible
        >
          <Markdown source={body} />
        </ProposedPlanCard>
      );
    }
    case 'question':
      return <ChatQuestionRecord call={block.call} />;
    case 'changes':
      return <ChatChanges files={block.files} />;
    case 'file':
      return <ChatSharedFileCard file={block.file} />;
    case 'visual':
      return <Visual spec={block.spec} />;
    case 'thinking': {
      // Open while it is what the agent is doing, folded once it moves on.
      const thinking = live && last;
      const thought = block.seconds
        ? t('sessions.chat.thoughtFor', { seconds: block.seconds })
        : t('sessions.chat.thought');
      return (
        <Trace key={thinking ? 'thinking' : 'thought'}>
          <TraceStep
            live={thinking}
            defaultOpen={thinking}
            icon={<Brain />}
            title={thinking ? t('sessions.chat.thinking') : thought}
          >
            <TraceNote>{block.text}</TraceNote>
          </TraceStep>
        </Trace>
      );
    }
    case 'tools':
      return <ChatToolGroup calls={block.calls} live={live} />;
    case 'explored':
      return <ChatToolGroup calls={block.calls} live={live} explored />;
    case 'subagents':
      // A subagent's own work is drawn by this block, one level down.
      return <ChatSubagents calls={block.calls} Block={ChatTurnBlock} />;
    case 'notice':
      return (
        <ChatMarker icon={block.notice === 'compacted' ? <Archive /> : <CircleStop />}>
          {t(`sessions.chat.notice.${block.notice}`)}
        </ChatMarker>
      );
    case 'model':
      return (
        <ChatMarker icon={<ArrowRightLeft />}>
          <Trans
            i18nKey="sessions.chat.notice.model"
            values={{ model: modelName(block.model) }}
            components={{ model: <strong /> }}
          />
        </ChatMarker>
      );
    case 'output':
      return <ChatCommandOutput text={block.text} failed={block.failed} />;
    case 'recap':
      return <ChatRecap text={block.text} />;
    case 'task':
      return (
        <ChatMarker icon={TASK_ICONS[block.status]}>
          {block.summary ?? t(`sessions.chat.task.${block.status}`)}
        </ChatMarker>
      );
  }
}
