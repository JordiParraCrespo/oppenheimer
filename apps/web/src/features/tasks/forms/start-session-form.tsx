import {
  Button,
  Callout,
  ChipSelect,
  type ChipSelectOption,
  Field,
  FieldLabel,
  Textarea,
} from '@oppenheimer/design-system-web';
import { Cloud, Cpu, GitBranch } from '@oppenheimer/design-system-web/icons';
import {
  AgentSelect,
  DictationField,
  dictateIntoField,
  ErrorAlert,
  effortChoiceFor,
  PermissionSelect,
  type ResolvedErrorMessage,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { AUTOMATION_PLACE_RULES, isVendorPlace } from '@oppenheimer/shared/automations';
import type { ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { defaultModelFor, toAgentOptions } from '../lib/agent-options';
import {
  agentFor,
  asAgent,
  asPlace,
  NO_REPOSITORY,
  type RepositoriesStatus,
  repositoryChipOptions,
  type StartRepository,
  type StartSessionValues,
  startReadiness,
  takesPermission,
} from '../lib/start-session';

/**
 * The launch dialog's form: the prompt, prefilled from the task, and the repository
 * (the project's first, then any other the workspace's GitHub installations reach),
 * where it runs, the host, agent and model, defaulted from the project. On a host the
 * repository may be none: the session opens in the host's home. What holds the start or
 * queues it is `startReadiness`'s; this draws its answer. Where is a host, Claude Code's
 * cloud started from a host (Claude Code only), or Cursor's cloud with no host (Cursor's
 * own agent and pick of model, offered once the reader has a key); a cloud session needs
 * a task; in Claude Code's cloud each host names the claude.ai account it would run on,
 * and the picked one is said under the chips. ⌘↩ starts. `offline` is the note for a host
 * that is away, and the button then reads Queue session. The prompt can be dictated.
 *
 * The rest is New session's foot row, with the same pickers: the branch the worktree
 * starts from (`branch` draws it for the picked repository), and on a host the
 * permission level where the agent takes one and the effort where the model does.
 *
 * Validated with React Hook Form's own rules: the body the API checks is built
 * from these choices (`toStartSession`), not typed into them.
 */
export function StartSessionForm({
  values,
  repositories,
  repositoriesStatus,
  onManageRepositories,
  hosts,
  cloudHosts,
  places,
  online,
  offline,
  homeOffline,
  account,
  branch,
  favourites,
  onFavouritesChange,
  onConfigureAgents,
  voice,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  values: StartSessionValues;
  /** The project's repositories, then every other one the workspace's installations reach. */
  repositories: readonly StartRepository[];
  /** Whether the rest are still being read, or a read failed (`repositoriesStatusOf`). */
  repositoriesStatus: RepositoriesStatus;
  /** Opens GitHub to grant the app more repositories; absent on a deployment with no app. */
  onManageRepositories?: () => void;
  hosts: ChipSelectOption[];
  /** The hosts as a place whose host only starts the session lists them: each with its claude.ai account. */
  cloudHosts: ChipSelectOption[];
  /** Where it can run: a host, Claude Code's cloud, Cursor's; one that cannot now is disabled. */
  places: ChipSelectOption[];
  /** Whether the host is online; an offline one queues the session, or holds one with no repository. */
  online: (hostId: string) => boolean;
  /** The note under the pickers when the session is queued for its offline host. */
  offline: (hostId: string) => ReactNode;
  /** In its place, with no repository picked: why the start waits for the host. */
  homeOffline: (hostId: string) => ReactNode;
  /** The line naming the claude.ai account a session the picked host starts runs on. */
  account: (hostId: string) => ReactNode;
  /** The branch chip for the picked repository; null is its base branch. */
  branch: (
    repository: StartRepository,
    value: string | null,
    onValueChange: (branch: string) => void,
  ) => ReactNode;
  /** The engine picker's starred models, New session's. */
  favourites: readonly string[];
  onFavouritesChange: (favourites: string[]) => void;
  /** Opens where the reader chooses which agents the picker holds. */
  onConfigureAgents: () => void;
  voice: VoiceInput;
  pending: boolean;
  error: ResolvedErrorMessage | null;
  onSubmit: (values: StartSessionValues) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { register, control, handleSubmit, getValues, setValue } = useForm<StartSessionValues>({
    values,
  });
  const hostId = useWatch({ control, name: 'hostId' });
  const place = useWatch({ control, name: 'place' });
  const promptEmpty = useWatch({ control, name: 'prompt', compute: (prompt) => !prompt.trim() });
  const repositoryId = useWatch({ control, name: 'repository' });
  const noRepository = repositoryId === null;
  const picked = repositories.find((row) => row.key === repositoryId);
  const agent = useWatch({ control, name: 'agent' });
  const rule = AUTOMATION_PLACE_RULES[place];
  const { hold, queues } = startReadiness({
    place,
    promptEmpty,
    noRepository,
    hasHosts: hosts.length > 0,
    hostOnline: hostId && rule.host !== null ? online(hostId) : null,
  });
  const repositoryOptions = repositoryChipOptions({
    repositories,
    status: repositoriesStatus,
    hostRuns: rule.host === 'runs',
    t,
  });
  const submit = handleSubmit(onSubmit);

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <Field>
        <FieldLabel htmlFor="start-prompt">{t('tasks.start.prompt')}</FieldLabel>
        <DictationField voice={voice} onText={dictateIntoField({ getValues, setValue }, 'prompt')}>
          <Textarea {...register('prompt')} id="start-prompt" rows={5} />
        </DictationField>
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Controller
          control={control}
          name="repository"
          render={({ field }) => (
            <ChipSelect
              value={field.value ?? NO_REPOSITORY}
              onValueChange={(value) => {
                field.onChange(value === NO_REPOSITORY ? null : value);
                // A branch belongs to one repository.
                setValue('branch', null);
              }}
              options={repositoryOptions}
              icon={<GitBranch />}
              aria-label={t('tasks.start.repository')}
              placeholder={t('tasks.start.repositoryPlaceholder')}
              searchPlaceholder={t('tasks.start.repositorySearch')}
              emptyText={t('tasks.start.noRepositories')}
              action={
                onManageRepositories
                  ? { label: t('common.repositoryAccess.manage'), onSelect: onManageRepositories }
                  : undefined
              }
            />
          )}
        />
        {picked ? (
          <Controller
            control={control}
            name="branch"
            render={({ field }) => <>{branch(picked, field.value, field.onChange)}</>}
          />
        ) : null}
        <Controller
          control={control}
          name="place"
          render={({ field }) => (
            <ChipSelect
              value={field.value}
              onValueChange={(value) => {
                const next = asPlace(value);
                if (!next) return;
                const leftVendor = isVendorPlace(field.value);
                field.onChange(next);
                const agent = agentFor(next, getValues('agent'));
                // A model of another agent, or of the vendor's, does not carry over.
                if (isVendorPlace(next)) setValue('model', null);
                else if (agent !== getValues('agent') || leftVendor) {
                  setValue('agent', agent);
                  setValue('model', defaultModelFor(agent));
                }
              }}
              options={places}
              icon={<Cloud />}
              aria-label={t('tasks.start.where')}
              placeholder={t('tasks.start.where')}
              searchPlaceholder={t('tasks.start.whereSearch')}
              emptyText={t('tasks.start.noPlaces')}
            />
          )}
        />
        {rule.host === null ? null : (
          <Controller
            control={control}
            name="hostId"
            rules={{ required: true }}
            render={({ field }) => (
              <ChipSelect
                value={field.value}
                onValueChange={field.onChange}
                options={rule.host === 'starts' ? cloudHosts : hosts}
                icon={<Cpu />}
                aria-label={t('tasks.start.host')}
                placeholder={t('tasks.start.hostPlaceholder')}
                searchPlaceholder={t('tasks.start.hostSearch')}
                emptyText={t('tasks.start.noHosts')}
              />
            )}
          />
        )}
        {rule.host === null ? null : (
          <Controller
            control={control}
            name="agent"
            render={({ field }) => (
              <Controller
                control={control}
                name="model"
                render={({ field: model }) => (
                  <Controller
                    control={control}
                    name="effort"
                    render={({ field: effort }) => (
                      <AgentSelect
                        // A place that names its agent offers that one alone.
                        agents={toAgentOptions().filter(
                          (option) => rule.agent === null || option.id === rule.agent,
                        )}
                        value={{ agent: field.value, model: model.value }}
                        onValueChange={(next) => {
                          const agent = asAgent(next.agent);
                          if (!agent) return;
                          field.onChange(agent);
                          model.onChange(next.model);
                        }}
                        favourites={favourites}
                        onFavouritesChange={onFavouritesChange}
                        // The cloud runs at its own effort; only a host's CLI takes one.
                        effort={
                          rule.host === 'runs'
                            ? effortChoiceFor(field.value, model.value, effort.value ?? undefined)
                            : null
                        }
                        onEffortChange={effort.onChange}
                        onConfigure={onConfigureAgents}
                      />
                    )}
                  />
                )}
              />
            )}
          />
        )}
        {rule.host === 'runs' && takesPermission(agent) ? (
          <Controller
            control={control}
            name="permission"
            render={({ field }) => (
              <PermissionSelect value={field.value} onValueChange={field.onChange} />
            )}
          />
        ) : null}
      </div>
      {hostId && rule.host === 'starts' ? account(hostId) : null}
      {hold === 'task' ? <Callout>{t('tasks.start.cloudNeedsTask')}</Callout> : null}
      {hold === 'repository' ? <Callout>{t('tasks.start.cloudNeedsRepository')}</Callout> : null}
      {hold === 'home' ? homeOffline(hostId) : null}
      {queues ? offline(hostId) : null}
      <ErrorAlert message={error?.message} correlationId={error?.correlationId} />
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" pending={pending} disabled={hold !== null}>
          {queues ? t('tasks.start.queue') : t('tasks.start.start')}
        </Button>
      </div>
    </form>
  );
}
