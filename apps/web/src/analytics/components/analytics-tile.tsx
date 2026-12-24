import { KpiTile } from '@oppenheimer/design-system-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { KpiFigure } from '../lib/kpi-figures';

/**
 * One headline figure as a tile, its head (accent, icon, label) taken from
 * its figure's entry so the tile and its placeholder never disagree. The
 * caller says the value, its unit, the line under it and the series to draw;
 * a figure nothing measured passes no series.
 */
export function AnalyticsTile({
  figure,
  ...props
}: { figure: KpiFigure } & Omit<ComponentProps<typeof KpiTile>, 'family' | 'icon' | 'label'>) {
  const { t } = useTranslation();
  const Icon = figure.icon;
  return <KpiTile family={figure.family} icon={<Icon />} label={t(figure.label)} {...props} />;
}
