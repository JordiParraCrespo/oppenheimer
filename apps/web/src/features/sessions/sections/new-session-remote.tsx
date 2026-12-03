import { Chip } from '@oppenheimer/design-system-web';
import { Cloud } from '@oppenheimer/design-system-web/icons';
import { runsRemotely } from '@oppenheimer/shared/agents';
import { useController, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from '../hooks/use-new-session-form';

/**
 * Whether the agent runs in its vendor's cloud with the session's terminal as
 * its client (Antigravity's Remote Agents, `agy --remote-agent`), bound to the
 * draft. Drawn only for an agent that can, on a host session: a host's cloud
 * place and a vendor's cloud already run at the vendor.
 */
export function NewSessionRemote() {
  const { t } = useTranslation();
  const { control } = useNewSessionDraft();
  const shown = useWatch({
    control,
    name: ['agent', 'where', 'cloudProvider'],
    compute: ([agent, where, provider]) =>
      runsRemotely(agent) && where !== 'cloud' && provider === null,
  });
  const { field } = useController({ control, name: 'remoteAgent' });

  if (!shown) return null;

  return (
    <Chip
      icon={<Cloud />}
      selected={field.value}
      aria-pressed={field.value}
      title={t('sessions.new.remoteAgent.hint')}
      onClick={() => field.onChange(!field.value)}
    >
      {t('sessions.new.remoteAgent.label')}
    </Chip>
  );
}
