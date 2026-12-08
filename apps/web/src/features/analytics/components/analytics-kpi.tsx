import type { ReactNode } from 'react';

/** One headline figure: its label, the figure under it, and a line saying more or why it is missing. */
export function AnalyticsKpi({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-card px-5 py-4">
      <span className="truncate text-sm text-fg-muted">{label}</span>
      <span className="truncate text-xl font-medium xl:text-2xl tracking-[-0.015em] text-fg tabular-nums">
        {value}
      </span>
      {detail === undefined ? null : <span className="text-xs text-fg-muted">{detail}</span>}
    </div>
  );
}
