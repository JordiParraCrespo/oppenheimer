import { PageHeaderMeta, PageHeaderSep } from '@oppenheimer/design-system-web';
import { formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsProjectLabel } from '../hooks/use-analytics-project-label';

/**
 * An AI page's line under the header: the project it is narrowed to, if any,
 * and the days it counts against the days before.
 */
export function AiPageMeta({
  from,
  to,
  days,
  projectId,
}: {
  from: string;
  to: string;
  days: number;
  projectId: string | undefined;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const inProject = useAnalyticsProjectLabel(projectId);
  const start = formatCalendarDay(from, locale);
  const meta =
    days === 1
      ? t('analytics.periodOneDay', { from: start })
      : t('analytics.period', { from: start, to: formatCalendarDay(to, locale), days });
  return (
    <PageHeaderMeta indent={false}>
      {inProject ? (
        <>
          <span className="text-fg">{inProject}</span>
          <PageHeaderSep />
        </>
      ) : null}
      <span className="figures">{meta}</span>
    </PageHeaderMeta>
  );
}
