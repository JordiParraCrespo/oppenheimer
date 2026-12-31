import { Chip } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/**
 * A `ChoiceRow` before its choices answer: the label written in the left
 * column at the field height, and the choices that need no data written as
 * unpicked pills (`written`). It owns the task form's row frame, the 96px
 * label column and its gap, so a row whose answer is read passes its bars as
 * `children` instead of copying the grid; `align` centres a one-line row.
 */
export function ChoiceRowSkeleton({
  label,
  written = [],
  align = 'start',
  children,
}: {
  label: string;
  written?: readonly string[];
  align?: 'start' | 'center';
  children?: ReactNode;
}) {
  return (
    <div
      className={`grid grid-cols-[96px_1fr] gap-3 ${align === 'center' ? 'items-center' : 'items-start'}`}
    >
      <span className="flex h-(--control-h-md) items-center text-sm text-fg-muted">{label}</span>
      <div aria-hidden className="flex flex-wrap items-center gap-1.5">
        {children}
        {written.map((choice) => (
          <Chip key={choice} variant="solid" size="md">
            {choice}
          </Chip>
        ))}
      </div>
    </div>
  );
}
