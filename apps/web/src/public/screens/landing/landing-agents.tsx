import { AgentMark } from '@oppenheimer/design-system-web';
import { CODING_AGENT_IDS, CODING_AGENTS } from '@oppenheimer/shared/agents';
import { useTranslation } from 'react-i18next';
import { LandingAgentPicker } from './landing-agent-picker';
import { LandingFeature } from './landing-feature';
import { LandingPhoto } from './landing-photo';
import { LandingSection } from './landing-section';
import { LandingSessions } from './landing-sessions';

const AGENTS = CODING_AGENT_IDS.filter((id) => id !== 'shell');

export function LandingAgents() {
  const { t } = useTranslation();

  return (
    <LandingSection
      id="agents"
      title={t('public.landing.agents.title')}
      titleRest={t('public.landing.agents.titleRest')}
    >
      <ul
        aria-label={t('public.landing.agents.list')}
        className="mt-12 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6"
      >
        {AGENTS.map((id) => (
          <li key={id} className="flex min-w-0 items-center gap-2.5 text-body">
            <AgentMark agent={id} className="size-5" />
            <span className="truncate">{CODING_AGENTS[id].label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-14 grid gap-12 md:grid-cols-2 md:gap-6">
        <LandingFeature
          title={t('public.landing.agents.parallel.title')}
          body={t('public.landing.agents.parallel.body')}
        >
          <LandingPhoto
            file="oppenheimer-groves"
            imageClassName="object-center"
            className="h-115 items-end p-5 lg:h-130"
          >
            <LandingSessions />
          </LandingPhoto>
        </LandingFeature>
        <LandingFeature
          title={t('public.landing.agents.pick.title')}
          body={t('public.landing.agents.pick.body')}
        >
          <LandingPhoto
            file="oppenheimer-einstein"
            imageClassName="object-bottom"
            className="h-115 items-end p-5 lg:h-130"
          >
            <LandingAgentPicker />
          </LandingPhoto>
        </LandingFeature>
      </div>
    </LandingSection>
  );
}
