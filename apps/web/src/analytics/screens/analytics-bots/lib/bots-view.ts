import type { BotAnalytics } from '@oppenheimer/frontend-consumer';
import { formatWait } from '../../../lib/sessions-view';

/**
 * Whether the bots did or were asked anything in the range: a turn or a
 * model call, a card, a goal's end, an automation's run or an artifact.
 */
function anyBotActivity(data: BotAnalytics): boolean {
  const { totals } = data;
  return (
    totals.turns > 0 ||
    totals.tokens > 0 ||
    totals.approvalsAsked + totals.questionsAsked > 0 ||
    totals.goalsEnded > 0 ||
    totals.automationRuns > 0 ||
    totals.artifactsKept > 0
  );
}

/**
 * Which of the Bots tab's states to draw: no bot in the workspace and nothing
 * to count (what bots are for, and New bot), bots but nothing in the range,
 * or the numbers. Session automations' runs still count with no bot.
 */
export function botsTabState(data: BotAnalytics): 'noBots' | 'empty' | 'measured' {
  if (anyBotActivity(data)) return 'measured';
  return data.bots === 0 ? 'noBots' : 'empty';
}

/** A share from 0 to 1 as a whole percent. */
export function formatShare(share: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
    share,
  );
}

/** A time in milliseconds the way the tab reads one: seconds under a minute, then hours and minutes. */
export function formatMs(ms: number, locale: string): string {
  return formatWait(ms / 1000, locale);
}
