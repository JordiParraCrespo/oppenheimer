import {
  ChatSource,
  ChatSources,
  TraceNote,
  TraceOutput,
  type TraceOutputLabels,
} from '@oppenheimer/design-system-web';
import { Globe, ListTodo, UsersIcon, Wrench } from '@oppenheimer/design-system-web/icons';
import { type BotToolStep, todosOf } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { readableOutput, type ToolAction } from '../../lib/tool-activity';
import { BotSubagents } from './bot-subagents';
import { searchResults } from './lib/search-results';

const PLAN_MARK = { completed: '✓', in_progress: '→', pending: '○' } as const;

/** How much of a call's output shows before "+N lines", as Codex's transcript caps a call. */
const OUTPUT_LINES = 5;

type Kind = ToolAction['kind'];

/** What a step's line and its fold draw for one kind of call. */
interface StepView<K extends Kind> {
  icon: ReactNode;
  /** The line: "Searched the web for “x”", "Updated its plan", "Read document" + "notes.md". */
  title: (
    t: TFunction,
    action: Extract<ToolAction, { kind: K }>,
  ) => { title: string; target?: string };
  /** What it returned, readable first, and the figure for the line's meta. */
  detail: (
    step: BotToolStep,
    t: TFunction,
    labels: TraceOutputLabels,
  ) => { meta?: string; body: ReactNode };
}

/** The raw output, cut at `OUTPUT_LINES`, JSON indented; nothing when it returned nothing. */
function rawDetail(step: BotToolStep, _t: TFunction, labels: TraceOutputLabels) {
  return {
    body: step.output ? (
      <TraceOutput maxLines={OUTPUT_LINES} labels={labels}>
        {readableOutput(step.output)}
      </TraceOutput>
    ) : null,
  };
}

/**
 * One entry per kind of call: a new kind is a `ToolAction` kind in
 * `tool-activity.ts` and its entry here.
 */
export const STEP_VIEWS: { [K in Kind]: StepView<K> } = {
  search: {
    icon: <Globe />,
    title: (t, action) => ({
      title: action.query
        ? t('bots.chat.activity.searchedFor', { query: action.query })
        : t('bots.chat.activity.searched'),
    }),
    // The pages the output carries as data, then the raw output behind a button.
    detail: (step, t, labels) => {
      const pages = searchResults(step.output ?? '');
      if (pages.length === 0) return rawDetail(step, t, labels);
      return {
        meta: t('bots.chat.activity.results', { count: pages.length }),
        body: (
          <div className="flex flex-col gap-2 pt-1">
            <ChatSources>
              {pages.map((page, index) => (
                <ChatSource key={page.url} index={index + 1} href={page.url} title={page.url}>
                  {page.title}
                </ChatSource>
              ))}
            </ChatSources>
            <TraceOutput maxLines={0} labels={labels}>
              {step.output ?? ''}
            </TraceOutput>
          </div>
        ),
      };
    },
  },
  plan: {
    icon: <ListTodo />,
    title: (t) => ({ title: t('bots.chat.activity.planned') }),
    // The to-do list it wrote, read from its input.
    detail: (step, t, labels) => {
      const items = todosOf(step.input.todos);
      if (items.length === 0) return rawDetail(step, t, labels);
      return {
        body: (
          <TraceNote>
            {items.map((item) => `${PLAN_MARK[item.status]} ${item.text}`).join('\n')}
          </TraceNote>
        ),
      };
    },
  },
  delegate: {
    icon: <UsersIcon />,
    title: (t, action) => ({ title: t('bots.chat.activity.delegated', { count: action.tasks }) }),
    // Each child's line, read from the runs the call stored.
    detail: (step, t, labels) => {
      const runs = step.subagents ?? [];
      if (runs.length === 0) return rawDetail(step, t, labels);
      const failed = runs.filter((run) => run.status !== 'completed').length;
      return {
        meta: failed > 0 ? t('bots.chat.activity.groupFailed', { count: failed }) : undefined,
        body: <BotSubagents runs={runs} />,
      };
    },
  },
  tool: {
    icon: <Wrench />,
    title: (_t, action) => ({ title: action.label, target: action.target }),
    detail: rawDetail,
  },
};

/** The view for a call's kind, typed to that kind. */
export function viewOf<K extends Kind>(action: Extract<ToolAction, { kind: K }>): StepView<K> {
  return STEP_VIEWS[action.kind as K] as StepView<K>;
}
