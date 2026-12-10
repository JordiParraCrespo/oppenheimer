import { cn } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/**
 * One labelled figure in a definition list, below the headline's large ones:
 * `md` for the headline's quieter row, `lg` for the year's streaks. A
 * `detail` line under it says how it compares or why it is missing.
 */
export function AnalyticsFigure({
  label,
  value,
  detail,
  size = 'md',
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  size?: 'md' | 'lg';
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd
        className={cn(
          'figures m-0 text-fg',
          size === 'lg'
            ? 'text-2xl leading-none font-medium tracking-[-0.02em]'
            : 'text-lg leading-tight',
        )}
      >
        {value}
      </dd>
      {detail === undefined ? null : <dd className="m-0 text-xs text-fg-muted">{detail}</dd>}
    </div>
  );
}
