import { AgentMark } from '@oppenheimer/design-system-web';
import { CODING_AGENT_IDS, CODING_AGENTS } from '@oppenheimer/shared/agents';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';
import { LandingShot } from './landing-shot';

const AGENTS = CODING_AGENT_IDS.filter((id) => id !== 'shell');

export function LandingAgents() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="agents" className="grid items-center gap-12 lg:grid-cols-2">
      <div>
        <LandingHeading title={t('agents.title')} body={t('agents.body')} />
        <ul
          aria-label={t('agents.list')}
          className="mt-8 grid max-w-md grid-cols-2 gap-x-6 gap-y-4"
        >
          {AGENTS.map((id) => (
            <li key={id} className="flex min-w-0 items-center gap-2.5 text-body">
              <AgentMark agent={id} className="size-5" />
              <span className="truncate">{CODING_AGENTS[id].label}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <LandingShot shot="agents" />
      </div>
    </LandingSection>
  );
}
