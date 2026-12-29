import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';
import { LandingShot } from './landing-shot';
import type { Shot } from './lib/shots';

/** A feature that needs the whole console to be seen: its words, then the screenshot at full width. */
export function LandingFeature({
  id,
  title,
  body,
  shot,
}: {
  id?: string;
  title: string;
  body: string;
  shot: Shot;
}) {
  return (
    <LandingSection id={id}>
      <LandingHeading title={title} body={body} />
      {/* On a phone the whole screen would be too small to read: it scrolls sideways instead. */}
      <div className="-mx-5 mt-10 overflow-x-auto px-5 sm:mx-0 sm:px-0 lg:mt-12">
        <LandingShot shot={shot} className="max-w-none min-w-180 sm:min-w-0" />
      </div>
    </LandingSection>
  );
}
