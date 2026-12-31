import { TraceCommand, TraceNote, TraceOutput } from '@oppenheimer/design-system-web';
import {
  FileText,
  Globe,
  ListTodo,
  Plug,
  SquareTerminal,
  UsersIcon,
  Wrench,
} from '@oppenheimer/design-system-web/icons';
import {
  type BotToolStep,
  looksAround,
  outputWasCut,
  searchResults,
  type ToolAction,
  todosOf,
} from '@oppenheimer/frontend-consumer';
import {
  ChatSearchOutput,
  ChatToolOutput,
  searchCountKey,
  webSearchWords,
} from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { BotSubagents } from './bot-subagents';

const PLAN_MARK = { completed: '✓', in_progress: '→', pending: '○' } as const;

type Kind = ToolAction['kind'];

/** What a step's line and its fold draw for one kind of call. */
interface StepView<K extends Kind> {
  /** The glyph over a group of only this kind. */
  icon: ReactNode;
  /** The glyph of one call, when it says more than its kind's. */
  stepIcon?: (step: BotToolStep, action: Extract<ToolAction, { kind: K }>) => ReactNode;
  /** The line's words once the call is done: "Searched the web for “x”", "Ran", "Read document". */
  title: (t: TFunction, action: Extract<ToolAction, { kind: K }>) => string;
  /** What the call acted on, after the words, done or running. */
  target?: (action: Extract<ToolAction, { kind: K }>) => ReactNode;
  /** What it returned, readable first, and the line's facts. */
  detail: (
    step: BotToolStep,
    t: TFunction,
  ) => { meta?: string; failed?: string; rail?: boolean; body: ReactNode };
}

/** The output as it came, long text cut, JSON as a tree; nothing when it returned nothing. */
function rawDetail(step: BotToolStep) {
  return {
    body: step.output ? (
      <TraceOutput>
        <ChatToolOutput text={step.output} />
      </TraceOutput>
    ) : null,
  };
}

/** One entry per kind of call: a new kind is a `ToolAction` kind and its entry here. */
export const STEP_VIEWS: { [K in Kind]: StepView<K> } = {
  search: {
    icon: <Globe />,
    title: (t, action) => {
      const { key, values } = webSearchWords(action.query, 'done');
      return t(key, values);
    },
    // The pages the output carries as data, then the raw output behind a button.
    detail: (step, t) => {
      const output = step.output ?? '';
      const pages = searchResults(output);
      if (pages.length === 0) return rawDetail(step);
      return {
        meta: t(searchCountKey(outputWasCut(step)), { count: pages.length }),
        body: (
          <TraceOutput>
            <ChatSearchOutput pages={pages} output={output} />
          </TraceOutput>
        ),
      };
    },
  },
  page: {
    icon: <Globe />,
    title: (t) => t('common.chat.tools.done.page'),
    target: (action) => (action.address ? <span title={action.url}>{action.address}</span> : null),
    detail: rawDetail,
  },
  command: {
    icon: <SquareTerminal />,
    title: (t) => t('common.chat.tools.done.command'),
    target: (action) => (action.command ? <TraceCommand>{action.command}</TraceCommand> : null),
    detail: rawDetail,
  },
  plan: {
    icon: <ListTodo />,
    title: (t) => t('common.chat.tools.done.plan'),
    // The to-do list it wrote, read from its input.
    detail: (step) => {
      const items = todosOf(step.input.todos);
      if (items.length === 0) return rawDetail(step);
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
    title: (t, action) => t('common.chat.tools.group.agents', { count: action.tasks }),
    // Each child's line, read from the runs the call stored.
    detail: (step, t) => {
      const runs = step.subagents ?? [];
      if (runs.length === 0) return rawDetail(step);
      const failed = runs.filter((run) => run.status !== 'completed').length;
      return {
        failed: failed > 0 ? t('common.chat.tools.failedCount', { count: failed }) : undefined,
        rail: true,
        body: <BotSubagents runs={runs} />,
      };
    },
  },
  tool: {
    icon: <Wrench />,
    stepIcon: (step, action) => {
      if (action.connected) return <Plug />;
      return looksAround(step) ? <FileText /> : <Wrench />;
    },
    title: (_t, action) => action.label,
    target: (action) => action.target,
    detail: rawDetail,
  },
};

/** The view for a call's kind, typed to that kind. */
export function viewOf<K extends Kind>(action: Extract<ToolAction, { kind: K }>): StepView<K> {
  return STEP_VIEWS[action.kind as K] as StepView<K>;
}
