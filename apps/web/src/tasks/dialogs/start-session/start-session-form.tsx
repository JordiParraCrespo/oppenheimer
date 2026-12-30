import { Button, Callout, Field, FieldLabel, Textarea } from '@oppenheimer/design-system-web';
import {
  type HostEntity,
  type StartSessionValues,
  startReadiness,
} from '@oppenheimer/frontend-consumer';
import {
  DictationField,
  dictateIntoField,
  ErrorAlert,
  PermissionSelect,
  type ResolvedErrorMessage,
  useLiveValues,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { agentTakesPermission } from '@oppenheimer/shared/agents';
import { AUTOMATION_PLACE_RULES } from '@oppenheimer/shared/automations';
import type { BaseSyntheticEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { startHolds } from './lib/start-session';
import { StartSessionBranch } from './start-session-branch';
import { StartSessionEngine } from './start-session-engine';
import { StartSessionFolder } from './start-session-folder';
import { StartSessionHostNote } from './start-session-host-note';
import { type RepositoryChoices, StartSessionRepository } from './start-session-repository';
import { StartSessionWhere } from './start-session-where';

/**
 * The launch dialog's form: the prompt, prefilled from the task, and the repository
 * (the project's first, then any other the workspace's GitHub installations reach),
 * where it runs, the host, agent and model, defaulted from the project. On a host the
 * repository may be none: the session opens in the host's home. What holds the start or
 * queues it is `startReadiness`'s; this draws its answer. Where is a host, Claude Code's
 * cloud started from a host (Claude Code only), or Cursor's cloud with no host (Cursor's
 * own agent and pick of model, offered once the reader has a key); a cloud session needs
 * a task; in Claude Code's cloud each host names the claude.ai account it would run on,
 * and the picked one is said under the chips (`StartSessionHostNote`), as is a host that is
 * away; the button then reads Queue session. ⌘↩ starts. The prompt can be dictated.
 * Defaults that change while it is open are followed until something is edited (`startHolds`).
 *
 * The choices are New session's foot row, one line under the box (`ComposerChoices`):
 * on the left the host and where on it (`StartSessionWhere`), the repository
 * (`StartSessionRepository`), the branch the worktree starts from (`StartSessionBranch`)
 * or, with no repository, the folder (`StartSessionFolder`) and, on a host, the permission
 * level where the agent takes one; on the right the agent, model and, on a host, the
 * effort where the model has one.
 *
 * Validated with React Hook Form's own rules: the body the API checks is built
 * from these choices (`toStartSession`), not typed into them.
 */
export function StartSessionForm({
  values,
  repositories,
  hosts,
  vendors,
  voice,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  values: StartSessionValues;
  /** The repositories it can start from, and what the chip asks of whoever reads them. */
  repositories: RepositoryChoices;
  hosts: readonly HostEntity[];
  /** The clouds the reader holds a key for. */
  vendors: readonly string[];
  voice: VoiceInput;
  pending: boolean;
  error: ResolvedErrorMessage | null;
  onSubmit: (values: StartSessionValues) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const form = useForm<StartSessionValues>({ defaultValues: values });
  const { register, control, handleSubmit, getValues, setValue } = form;
  useLiveValues(form, values, startHolds);
  // Marked as the person's, as a registered field's is, so a new default does not take it back.
  const pick: typeof setValue = (name, value) => setValue(name, value, { shouldDirty: true });
  const hostId = useWatch({ control, name: 'hostId' });
  const place = useWatch({ control, name: 'place' });
  const promptEmpty = useWatch({ control, name: 'prompt', compute: (prompt) => !prompt.trim() });
  const repositoryId = useWatch({ control, name: 'repository' });
  const noRepository = repositoryId === null;
  const folderPicked = useWatch({ control, name: 'folder', compute: (path) => path !== null });
  const picked = repositories.repositories.find((row) => row.key === repositoryId);
  const agent = useWatch({ control, name: 'agent' });
  const rule = AUTOMATION_PLACE_RULES[place];
  const host = hosts.find((row) => row.id === hostId);
  const readiness = startReadiness({
    place,
    promptEmpty,
    noRepository,
    folderPicked,
    hasHosts: hosts.length > 0,
    hostOnline: hostId && rule.host !== null ? Boolean(host?.online) : null,
  });
  const { hold, queues } = readiness;
  const ready = hold === null && !pending;
  // The shortcut reaches this past the disabled button, so it asks the same question.
  const submit = (event: BaseSyntheticEvent) => {
    event.preventDefault();
    if (ready) void handleSubmit(onSubmit)(event);
  };
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event);
      }}
    >
      <Field>
        <FieldLabel htmlFor="start-prompt">{t('tasks.start.prompt')}</FieldLabel>
        <DictationField voice={voice} onText={dictateIntoField({ getValues, setValue }, 'prompt')}>
          <Textarea {...register('prompt')} id="start-prompt" rows={5} />
        </DictationField>
      </Field>
      {/* New session's foot row, which wraps here rather than cutting a label short. */}
      <div className="-mx-0.5 flex flex-wrap items-center gap-0.5">
        <StartSessionWhere
          form={{ getValues, setValue: pick }}
          place={place}
          hostId={hostId}
          hosts={hosts}
          vendors={vendors}
        />
        <StartSessionRepository
          control={control}
          setValue={pick}
          hostRuns={rule.host === 'runs'}
          {...repositories}
        />
        {noRepository && rule.host === 'runs' && hostId ? (
          <Controller
            control={control}
            name="folder"
            render={({ field }) => (
              <StartSessionFolder
                hostId={hostId}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
        ) : null}
        {picked ? (
          <Controller
            control={control}
            name="branch"
            render={({ field }) => (
              <StartSessionBranch
                repository={picked}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
        ) : null}
        {rule.host === 'runs' && agentTakesPermission(agent) ? (
          <Controller
            control={control}
            name="permission"
            render={({ field }) => (
              <PermissionSelect value={field.value} onValueChange={field.onChange} />
            )}
          />
        ) : null}
        {rule.host === null ? null : (
          // The agent, model and effort, at the row's right end as in New session's foot row.
          <span className="ml-auto flex items-center">
            <StartSessionEngine control={control} place={place} />
          </span>
        )}
      </div>
      {host ? (
        <StartSessionHostNote host={host} starts={rule.host === 'starts'} readiness={readiness} />
      ) : null}
      {hold === 'host' ? <Callout>{t('tasks.start.noHosts')}</Callout> : null}
      {hold === 'task' ? <Callout>{t('tasks.start.cloudNeedsTask')}</Callout> : null}
      {hold === 'repository' ? <Callout>{t('tasks.start.cloudNeedsRepository')}</Callout> : null}
      <ErrorAlert message={error?.message} correlationId={error?.correlationId} />
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={pending} disabled={!ready}>
          {queues ? t('tasks.start.queue') : t('tasks.start.start')}
        </Button>
      </div>
    </form>
  );
}
