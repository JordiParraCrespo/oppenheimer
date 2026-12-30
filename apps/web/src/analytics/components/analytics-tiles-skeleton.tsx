import { KpiGrid, KpiTileSkeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { KpiFigure } from '../lib/kpi-figures';

/** A page's headline before it answers: each tile's head written and its sparkline's place held. */
export function AnalyticsTilesSkeleton({
  figures,
}: {
  figures: Readonly<Record<string, KpiFigure>>;
}) {
  const { t } = useTranslation();
  return (
    <KpiGrid>
      {Object.values(figures).map((figure) => {
        const Icon = figure.icon;
        return (
          <KpiTileSkeleton
            key={figure.label}
            family={figure.family}
            icon={<Icon />}
            label={t(figure.label)}
            sparkline={figure.sparkline}
          />
        );
      })}
    </KpiGrid>
  );
}
