import { TraceLive } from '@oppenheimer/design-system-web';
import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { ThinkingOrb } from 'thinking-orbs';
import { liveLabel } from '../../lib/tool-activity';
import { BotTraceStepLive } from '../bot-activity/bot-trace-step-live';
import { BotTurnClock } from '../bot-turn-clock';
import { BotSubagentsLive } from './bot-subagents-live';

/**
 * The turn in flight, after what it has done so far (the Bots frame's live
 * line): Waiting while it queues, that it waits on its provider while the
 * engine retries a refused call ("Anthropic is limiting requests, retrying…"),
 * the turn's thinking word ("Pondering") before its first word or call, what
 * the running call is doing ("Searching the web for …"), Writing while its
 * words stream; its clock
 * beside it once it has started. A running call is the line it will settle
 * into, a spinner for its glyph; a `delegate`'s children hang under it as they
 * work, and the line counts the ones done. Between calls the orb turns.
 */
export function BotTurnLive({
  queued,
  step,
  subagents,
  writing,
  waitingOn,
  provider,
  since,
  seed,
}: {
  queued: boolean;
  /** The call running now, if one is. */
  step: BotToolStep | undefined;
  /** Where that call's children are, when it is a `delegate` the stream has told of. */
  subagents: readonly BotSubagentProgress[] | undefined;
  /** Whether text is streaming in. */
  writing: boolean;
  /** Why the engine waits to try a refused call again; none while it does not. */
  waitingOn?: 'rate_limit' | 'unavailable';
  /** The provider's name, for the wait. */
  provider: string;
  /** When it started, for its clock; null draws none. */
  since: Date | null;
  /** What picks the thinking word, so it holds while the clock is left out; `since` by default. */
  seed?: number;
}) {
  const { t } = useTranslation();
  const label = liveLabel({
    queued,
    step,
    subagents,
    writing,
    seed: seed ?? since?.getTime() ?? 0,
  });
  const text =
    !queued && waitingOn
      ? t(`bots.chat.turn.retrying.${waitingOn}`, { provider })
      : t(label.key, label.values);
  const clock = since && !queued ? <BotTurnClock since={since} /> : undefined;
  if (subagents?.length) return <BotSubagentsLive summary={text} clock={clock} runs={subagents} />;
  if (!step || queued || waitingOn) {
    return (
      <TraceLive
        glyph={<ThinkingOrb aria-hidden className="shrink-0" size={20} state="solving" />}
        elapsed={clock}
      >
        {text}
      </TraceLive>
    );
  }
  return <BotTraceStepLive step={step} words={text} clock={clock} />;
}
