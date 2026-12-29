import type { BotToolSetting } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

interface ToolGroupSummary {
  total: number;
  ask: number;
  off: number;
  changed: number;
}

/** How a group's tools stand: how many, how many ask, are off, were set. */
export function summarizeToolGroup(tools: readonly BotToolSetting[]): ToolGroupSummary {
  return {
    total: tools.length,
    ask: tools.filter((tool) => tool.decision === 'ask').length,
    off: tools.filter((tool) => tool.decision === 'off').length,
    changed: tools.filter((tool) => tool.set !== null).length,
  };
}

/** The same in words: "8 tools · 2 ask". */
export function toolSummaryText(tools: readonly BotToolSetting[], t: TFunction): string {
  const summary = summarizeToolGroup(tools);
  return [
    t('bots.settings.permissions.summary.tools', { count: summary.total }),
    summary.ask ? t('bots.settings.permissions.summary.ask', { count: summary.ask }) : null,
    summary.off ? t('bots.settings.permissions.summary.off', { count: summary.off }) : null,
    summary.changed
      ? t('bots.settings.permissions.summary.changed', { count: summary.changed })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
