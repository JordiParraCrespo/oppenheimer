import { Trace, TraceGroup } from '@oppenheimer/design-system-web';
import { Search } from '@oppenheimer/design-system-web/icons';
import { sharedKind, type TraceRun, toolAction } from '@oppenheimer/frontend-consumer';
import { useExploredLine } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { groupSummary } from '../../lib/tool-activity';
import { BotTraceStep } from './bot-trace-step';
import { STEP_VIEWS } from './step-views';

/**
 * Calls made one after another: a lone one is its own line. Several fold
 * into one ("Used 5 tools"), under their kind's glyph when they share one,
 * that opens to those same lines; ones that only looked around (a `get_`,
 * `list_`, `read_` or `search_` tool, the web search) fold into an "Explored"
 * line that names what they read, "Exploring" while the call running now is
 * one more of them.
 */
export function BotTraceRun({ run }: { run: TraceRun }) {
  const { t } = useTranslation();
  const exploredLine = useExploredLine();
  const [only] = run.steps;
  const exploring = run.kind === 'explored' && run.exploring;
  if (only && run.steps.length === 1 && !exploring) {
    return (
      <Trace>
        <BotTraceStep key={only.callId} step={only} />
      </Trace>
    );
  }

  const failures = run.steps.filter((step) => step.isError).length;
  const failed =
    failures > 0 ? t('bots.chat.activity.groupFailed', { count: failures }) : undefined;
  const steps = run.steps.map((step) => <BotTraceStep key={step.callId} step={step} />);
  if (run.kind === 'explored') {
    return (
      <TraceGroup
        icon={<Search />}
        summary={
          run.exploring ? (
            <span className="motion-safe:animate-shimmer">{t('bots.chat.activity.exploring')}</span>
          ) : (
            t('bots.chat.activity.explored')
          )
        }
        detail={exploredLine(run.parts)}
        failed={failed}
      >
        {steps}
      </TraceGroup>
    );
  }
  const actions = run.steps.map(toolAction);
  return (
    <TraceGroup
      icon={STEP_VIEWS[sharedKind(actions) ?? 'tool'].icon}
      summary={t(groupSummary(actions), { count: run.steps.length })}
      failed={failed}
    >
      {steps}
    </TraceGroup>
  );
}
