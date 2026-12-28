import { useTranslation } from 'react-i18next';
import { AiPageState } from '../../ai-page-state/ai-page-state';
import { LIMIT_FIGURES } from '../../lib/kpi-figures';
import { AiLimits } from './ai-limits';

/** AI's Limits page: the plan's windows read under Suspense. */
export function AnalyticsLimitsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: LIMIT_FIGURES,
        charts: [t('analytics.ai.limits.weeklyTitle'), t('analytics.ai.limits.fiveHourTitle')],
      }}
      loadFailed={t('analytics.ai.limits.loadFailed')}
    >
      <AiLimits />
    </AiPageState>
  );
}
