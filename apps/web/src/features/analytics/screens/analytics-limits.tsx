import { useTranslation } from 'react-i18next';
import { AiLimits } from '../sections/ai-limits';
import { AiPageState } from '../sections/ai-page-state';

/** AI's Limits page: the plan's windows read under Suspense. */
export function AnalyticsLimitsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: [
          t('analytics.ai.limits.weekUsed'),
          t('analytics.ai.limits.pace'),
          t('analytics.ai.limits.runsOut'),
          t('analytics.ai.limits.windowsFull'),
        ],
        charts: [t('analytics.ai.limits.weeklyTitle'), t('analytics.ai.limits.fiveHourTitle')],
        table: null,
      }}
      loadFailed={t('analytics.ai.limits.loadFailed')}
    >
      <AiLimits />
    </AiPageState>
  );
}
