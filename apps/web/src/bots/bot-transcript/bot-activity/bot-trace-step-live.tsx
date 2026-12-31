import { Trace, TraceStep } from '@oppenheimer/design-system-web';
import { type BotToolStep, toolAction } from '@oppenheimer/frontend-consumer';
import type { ReactNode } from 'react';
import { viewOf } from './step-views';

/** The call running now, on the line it will settle into (`BotTraceStep`), its words the turn's live ones. */
export function BotTraceStepLive({
  step,
  words,
  clock,
}: {
  step: BotToolStep;
  /** "Running", "Fetching", "Using Get issue"; what it acts on follows. */
  words: string;
  clock: ReactNode;
}) {
  const action = toolAction(step);
  const view = viewOf(action);
  return (
    <Trace>
      <TraceStep live icon={view.icon} title={words} target={view.target?.(action)} meta={clock} />
    </Trace>
  );
}
