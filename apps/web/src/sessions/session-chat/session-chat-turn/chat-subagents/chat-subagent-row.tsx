import { TraceOutput, TraceStep } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import {
  blocksOf,
  type ChatBlock,
  type ChatToolCall,
  modelName,
  subagentActivityOf,
  subagentAnswerOf,
  subagentFailed,
  subagentOutcomeOf,
  subagentStateOf,
  subagentTurnOf,
} from '@oppenheimer/frontend-consumer';
import { ChatToolOutput } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { liveWords, wordsNameTarget } from '../../../lib/chat-call-words';
import { ChatSubagentFacts } from './chat-subagent-facts';

/** How the row draws one block of the subagent's own work: the turn's own block. */
export type SubagentBlock = ComponentType<{ block: ChatBlock; live: boolean; last: boolean }>;

/**
 * One subagent a call started, on one line as the terminal lists them under
 * its prompt: its task, how it failed in red with why under it, what it is
 * doing now while it runs, its kind, then its clock and the tokens it holds,
 * which a long task never pushes out. When the host sent its work, the line
 * opens to it: the model and the calls it made, then its steps, drawn as a
 * turn's blocks are; with none, to all it answered, or why it failed.
 */
export function ChatSubagentRow({ call, Block }: { call: ChatToolCall; Block: SubagentBlock }) {
  const { t } = useTranslation();
  const subagent = call.subagent;
  const state = subagentStateOf(call);
  const running = state === 'running';
  const failed = subagentFailed(call);
  const name = call.description ?? call.target ?? t('sessions.chat.subagents.untitled');
  const kind = subagent?.type ?? (call.target !== name ? call.target : null);
  const activity = running ? subagentActivityOf(subagent) : null;
  const doing = activity ? activityLine(activity, t) : null;
  const note = [doing, subagent?.name, kind].filter(Boolean).join(' · ');
  const blocks =
    subagent && subagent.steps.length > 0 ? blocksOf(subagentTurnOf(subagent, running)) : [];
  const facts = [
    modelName(subagent?.model ?? null),
    subagent && subagent.calls > 0
      ? t('sessions.chat.subagents.calls', { count: subagent.calls })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const said = running ? null : subagentAnswerOf(call);

  const answer = said ? (
    <TraceOutput>
      <ChatToolOutput text={said} />
    </TraceOutput>
  ) : null;

  return (
    <TraceStep
      live={running}
      icon={<Bot />}
      title={name}
      failed={
        failed
          ? t(`sessions.chat.subagents.state.${state === 'stopped' ? 'stopped' : 'failed'}`)
          : undefined
      }
      error={failed ? subagentOutcomeOf(call) : undefined}
      note={note}
      meta={<ChatSubagentFacts call={call} />}
    >
      {blocks.length > 0 ? (
        <div className="flex flex-col gap-3 pb-2">
          {facts ? <p className="m-0 text-fg-subtle text-xs">{facts}</p> : null}
          {blocks.map((block, index) => (
            <Block key={block.id} block={block} live={running} last={index === blocks.length - 1} />
          ))}
        </div>
      ) : (
        answer
      )}
    </TraceStep>
  );
}

/** What it is doing now, on its line: "Searching Collector", a web search's words alone. */
function activityLine(call: ChatToolCall, t: TFunction): string {
  const words = liveWords(call, t);
  return wordsNameTarget(call) ? words : `${words} ${nameOf(call.target)}`.trim();
}

/** What a call acted on, short: a path's last part, a command's first line. */
function nameOf(target: string | null): string {
  const line = target?.split('\n')[0]?.trim() ?? '';
  return /^[^\s]+\/[^\s/]+$/.test(line) ? (line.split('/').at(-1) ?? line) : line;
}
