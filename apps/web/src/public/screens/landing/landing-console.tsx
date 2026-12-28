import {
  AgentMark,
  BrandMark,
  Button,
  SessionItem,
  SessionList,
  Wordmark,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { LandingBrowser } from './landing-browser';
import { LandingTerminal } from './landing-terminal';
import { EXAMPLE_SESSIONS, EXAMPLE_STATE } from './lib/example-sessions';

/** The console with one session open: the list, the agent's terminal, and the app it is changing. */
export function LandingConsole() {
  const { t } = useTranslation();

  return (
    <div className="flex h-110 w-full overflow-hidden rounded-t-lg bg-canvas shadow-modal">
      <div className="hidden w-60 shrink-0 flex-col gap-4 border-r border-border-subtle bg-sidebar p-3 md:flex">
        <div className="flex items-center gap-2 px-1 pt-1">
          <BrandMark size={20} />
          <Wordmark size={15} />
        </div>
        <Button block>{t('nav.newSession')}</Button>
        <SessionList>
          {EXAMPLE_SESSIONS.map(({ key, status }, index) => (
            <SessionItem
              key={key}
              name={t(`public.landing.example.sessions.${key}`)}
              state={EXAMPLE_STATE[status]}
              attention={status === 'needsYou' ? 'needs-you' : undefined}
              active={index === 0}
            />
          ))}
        </SessionList>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle px-4">
          <AgentMark agent="claude-code" />
          <span className="truncate text-operate font-medium">
            {t('public.landing.example.sessions.export')}
          </span>
        </div>
        <LandingTerminal />
      </div>
      <LandingBrowser className="hidden w-80 border-l border-border-subtle lg:flex" />
    </div>
  );
}
