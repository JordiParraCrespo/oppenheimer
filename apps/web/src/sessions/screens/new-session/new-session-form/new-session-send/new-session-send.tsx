import { cloudLaunchFailure } from '@oppenheimer/frontend-consumer';
import {
  useHostsSnapshot,
  useProjectsSnapshot,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { lastFailure } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from '../hooks/use-new-session-form';
import { newSessionName } from '../lib/new-session-task';
import { CloudLaunchAlert } from './cloud-launch-alert';
import { useAutoStart } from './hooks/use-auto-start';
import { useCloudLaunch } from './hooks/use-cloud-launch';
import { useHostStart } from './hooks/use-host-start';
import { useSendAttempt } from './hooks/use-send-attempt';
import { useSendGate } from './hooks/use-send-gate';
import { useSessionPageAhead } from './hooks/use-session-page-ahead';
import { dictationVocabulary } from './lib/dictation-vocabulary';
import { NewSessionComposer } from './new-session-composer';

/**
 * The composer of New session and the requests the draft makes: whether it
 * can be sent (`useSendGate`), and the start itself, on its host
 * (`useHostStart`) or at the vendor picked (`useCloudLaunch`), one attempt
 * between them (`useSendAttempt`). During render it reads only the gate and
 * the requests' state; the rest of the draft and the projects are read once,
 * on send, so an effort pick or a projects refetch never reaches it. The chips
 * arrive as elements so a host pick, which re-renders this component, does not
 * re-render them.
 */
export function NewSessionSend({
  scope,
  tools,
  engine,
}: {
  scope: ReactNode;
  tools: ReactNode;
  engine: ReactNode;
}) {
  const { t } = useTranslation();
  const search = useSearch({ from: '/_authenticated/sessions/new' });
  const { getValues } = useNewSessionDraft();
  const gate = useSendGate();
  const attempt = useSendAttempt();
  useSessionPageAhead();
  const onHost = useHostStart(attempt);
  const cloud = useCloudLaunch(attempt);
  const projects = useProjectsSnapshot();
  const hosts = useHostsSnapshot();
  const voice = useVoiceDictation(() => dictationVocabulary(projects(), hosts()));

  /**
   * Starts the session the draft describes. `name` is the person's name for
   * it, the one typed beside the project, unless the start is not the
   * person's press (below).
   */
  function start(prompt: string, files: File[], name = newSessionName()) {
    if (getValues('cloudProvider')) cloud.start(prompt, files);
    else if (gate.hostKnown !== false) void onHost.start(prompt, files, name);
  }

  useAutoStart(
    search.start === true,
    gate.startsAlone,
    // Another screen's Open terminal starts a blank terminal through here: the
    // name held for the session being written is not this one's, and is kept.
    () => start('', [], ''),
  );

  const failure = lastFailure([...onHost.requests, cloud.request]);
  // The launch at a vendor says what fixes it; any other failure keeps the generic alert.
  const cloudFailure =
    failure.error && failure.error === cloud.request.error
      ? cloudLaunchFailure(cloud.request.error)
      : null;

  return (
    <div className="flex flex-col gap-4.5">
      <NewSessionComposer
        onSubmit={start}
        busy={onHost.pending || cloud.request.isPending}
        taskOptional={gate.taskOptional}
        disabled={gate.disabled}
        scope={scope}
        tools={tools}
        engine={engine}
        voice={voice}
      />

      <ErrorAlert
        message={gate.atVendor && cloud.filesRefused ? t('sessions.new.cloudNoFiles') : null}
        onDismiss={cloud.dismissFilesRefused}
      />
      {cloudFailure ? (
        <CloudLaunchAlert
          failure={cloudFailure}
          vendor={gate.vendor?.label ?? t('sessions.new.cloudFailure.vendor')}
          // In a tab of its own: leaving New session would drop the task typed here.
          onConnect={() => window.open('/settings/cloud-agents', '_blank', 'noopener')}
          onRetry={cloud.retry}
          onDismiss={() => cloud.request.reset()}
        />
      ) : (
        <ErrorAlert error={failure.error} fallback={t('sessions.new.failed')} />
      )}
    </div>
  );
}
