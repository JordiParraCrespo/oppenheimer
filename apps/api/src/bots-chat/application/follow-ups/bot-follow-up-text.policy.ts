import { BotFollowUpEntity } from '../../domain/follow-ups/bot-follow-up.entity';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { formatToolTime } from '../../domain/tools/bot-tool-text.policy';

/** What a follow-up last verified, as a tool or a check is told it. */
export function lastVerifiedText(followUp: BotFollowUpEntity, timeZone: string): string {
  const { lastVerifiedState: state, lastVerifiedAt: at } = followUp;
  return state && at
    ? promptText('core/wake-check-back.last-verified', {
        state,
        at: formatToolTime(at, timeZone),
      })
    : promptText('core/wake-check-back.none-verified');
}

/** One follow-up as a line of `list_follow_ups`, times in the turn's zone. */
export function followUpLine(followUp: BotFollowUpEntity, timeZone: string): string {
  const time = (at: Date) => formatToolTime(at, timeZone);
  const when = followUp.active
    ? promptText('core/tools-check-back.list-follow-ups-next', {
        next: followUp.nextCheckAt ? time(followUp.nextCheckAt) : '-',
        deadline: time(followUp.deadlineAt),
      })
    : promptText('core/tools-check-back.list-follow-ups-ended', {
        endedAt: followUp.endedAt ? time(followUp.endedAt) : '-',
      });
  const line = promptText('core/tools-check-back.list-follow-ups-item', {
    followUpId: followUp.id,
    status: followUp.status,
    target: followUp.target,
    condition: followUp.condition ?? promptText('core/wake-check-back.no-condition'),
    lastVerified: lastVerifiedText(followUp, timeZone),
    when,
  });
  return followUp.evidence
    ? `${line} ${promptText('core/tools-check-back.list-follow-ups-evidence', { evidence: followUp.evidence })}`
    : line;
}
