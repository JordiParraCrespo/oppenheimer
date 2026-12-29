/** A section's title and the sentence under it, in the sign-in screens' type. */
export function LandingHeading({ title, body }: { title: string; body?: string }) {
  return (
    <div>
      <h2 className="font-display text-h2 font-semibold text-pretty sm:text-h1">{title}</h2>
      {body ? <p className="mt-4 max-w-xl text-lg text-pretty text-fg-muted">{body}</p> : null}
    </div>
  );
}
