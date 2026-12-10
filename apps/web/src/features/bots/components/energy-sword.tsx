/**
 * The energy sword a Jedi bot's ⚔️ reaction is drawn as, one emoji wide:
 * a steel hilt and guard at the lower left, the blade rising to the upper
 * right, a white core inside a blue blade inside its halo. Decorative: the
 * reaction around it says the emoji to a screen reader.
 */
export function EnergySword() {
  return (
    <svg viewBox="0 0 24 24" className="size-[1em]" aria-hidden="true" focusable="false">
      <line
        x1="8.4"
        y1="15.6"
        x2="20.4"
        y2="3.6"
        stroke="var(--energy-blade)"
        strokeOpacity="0.35"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <line
        x1="8.4"
        y1="15.6"
        x2="20.4"
        y2="3.6"
        stroke="var(--energy-blade)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <line
        x1="8.4"
        y1="15.6"
        x2="20.4"
        y2="3.6"
        stroke="var(--energy-core)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <line
        x1="3.6"
        y1="20.4"
        x2="8.4"
        y2="15.6"
        stroke="var(--energy-hilt)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <line
        x1="6.8"
        y1="14"
        x2="10"
        y2="17.2"
        stroke="var(--energy-guard)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
