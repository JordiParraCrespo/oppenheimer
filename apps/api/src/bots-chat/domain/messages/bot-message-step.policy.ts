import type { SessionId } from '@oppenheimer/shared';
import { rateLimitOfRecord } from '../turns/bot-rate-limit.policy';
import { toSubagentRuns } from '../turns/bot-subagent.policy';
import { toMailDraft } from './bot-mail-draft.policy';
import type { BotToolStep } from './bot-message.entity';
import { stepOutcomeOfRecord } from './bot-step-outcome.policy';
import { toVisual } from './bot-visual.policy';

/** The session a step reached: only the tool that reached it writes the field, as that session's id. */
export function isStepSessionId(value: unknown): value is SessionId {
  return typeof value === 'string';
}

/** A stored step, narrowed once: what the column holds is what the mapper wrote. */
export function toToolStep(raw: Record<string, unknown>): BotToolStep {
  return {
    callId: String(raw.callId ?? ''),
    name: String(raw.name ?? ''),
    input: raw.input ?? null,
    output: typeof raw.output === 'string' ? raw.output : null,
    isError: raw.isError === true,
    sessionId: isStepSessionId(raw.sessionId) ? raw.sessionId : null,
    subagents: toSubagentRuns(raw.subagents),
    allowedBy: typeof raw.allowedBy === 'string' ? raw.allowedBy : null,
    mailDraft: toMailDraft(raw.mailDraft),
    visual: toVisual(raw.visual),
    rateLimit: rateLimitOfRecord(raw.rateLimit),
    outcome: stepOutcomeOfRecord(raw.outcome),
  };
}
