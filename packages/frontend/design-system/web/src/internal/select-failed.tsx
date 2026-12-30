import type * as React from 'react';

/**
 * A picker's read that failed, under its list: what failed and the way to try
 * again, outside the list's scroll so it is never scrolled out of sight.
 */
export function SelectFailed({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-2 border-t border-border-subtle px-3 py-2 text-[12.5px] text-fg-muted"
    >
      {children}
    </div>
  );
}
