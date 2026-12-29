import type { ReactNode } from 'react';

/** One titled column of the footer's links. */
export function FooterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <nav aria-label={title} className="flex flex-col items-start gap-3 text-operate">
      <p className="text-fg-subtle">{title}</p>
      {children}
    </nav>
  );
}
