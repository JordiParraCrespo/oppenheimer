import { AgentMark, cn } from '@oppenheimer/design-system-web';
import { Check, Monitor } from '@oppenheimer/design-system-web/icons';
import { CODING_AGENTS } from '@oppenheimer/shared/agents';
import { useTranslation } from 'react-i18next';

const OFFERED = ['claude-code', 'codex', 'antigravity'] as const;

/** New session's pickers: the host it runs on, and the agent list open. */
export function LandingAgentPicker() {
  const { t } = useTranslation();

  return (
    <div className="w-full max-w-sm rounded-lg bg-card p-2 shadow-modal">
      <div className="flex items-center gap-3 px-2.5 py-2 text-operate">
        <Monitor className="size-4 text-fg-subtle" />
        <span className="text-fg-muted">{t('public.landing.example.picker.host')}</span>
        <span className="ml-auto font-medium">mac-studio</span>
      </div>
      <div className="mt-2 border-t border-border-subtle pt-2">
        {OFFERED.map((id, index) => (
          <div
            key={id}
            className={cn(
              'flex items-center gap-3 rounded-sm px-2.5 py-2 text-operate',
              index === 0 && 'bg-selected-surface font-medium',
            )}
          >
            <AgentMark agent={id} />
            {CODING_AGENTS[id].label}
            {index === 0 ? <Check className="ml-auto size-4 text-primary" /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
