import type { ReactNode } from 'react';

/** A picture of the product over the sentence it illustrates. */
export function LandingFeature({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col">
      {children}
      <h3 className="mt-6 text-h3 font-medium">{title}</h3>
      <p className="mt-2 max-w-prose text-body text-fg-muted">{body}</p>
    </article>
  );
}
