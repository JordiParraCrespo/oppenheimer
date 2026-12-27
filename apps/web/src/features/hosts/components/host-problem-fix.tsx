import { sentenceParts } from '../lib/host-problems';

/** What to do about a problem, its commands set apart to be copied whole. */
export function HostProblemFix({ fix }: { fix: string }) {
  return sentenceParts(fix).map(({ text, command }) =>
    command ? (
      <code key={text} className="font-mono text-[12.5px] sm:whitespace-nowrap">
        {text}
      </code>
    ) : (
      text
    ),
  );
}
