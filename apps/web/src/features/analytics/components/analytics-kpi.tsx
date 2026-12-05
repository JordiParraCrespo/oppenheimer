import type { ReactNode } from 'react';

/** One headline figure: its label, and the figure under it. */
export function AnalyticsKpi({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-card px-5 py-4">
      <span className="truncate text-sm text-fg-muted">{label}</span>
      <span className="truncate text-xl font-medium xl:text-2xl tracking-[-0.015em] text-fg tabular-nums">
        {value}
      </span>
    </div>
  );
}
