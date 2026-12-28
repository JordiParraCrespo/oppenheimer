import {
  Button,
  Callout,
  ChipSelect,
  type ChipSelectOption,
  Field,
  FieldLabel,
  Textarea,
} from '@oppenheimer/design-system-web';
import { Cloud, Cpu, Folder } from '@oppenheimer/design-system-web/icons';
import {
  DictationField,
  dictateIntoField,
  ErrorAlert,
  PermissionSelect,
  type ResolvedErrorMessage,
  useLiveValues,
  type VoiceInput,
} from '@oppenheimer/frontend-web';
import { AUTOMATION_PLACE_RULES, isVendorPlace } from '@oppenheimer/shared/automations';
import { type BaseSyntheticEvent, type ReactNode, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { defaultModelFor } from '../lib/agent-options';
import {
  agentFor,
  NO_REPOSITORY,
  parseWhere,
  type RepositoriesStatus,
  repositoryChipOptions,
  type StartRepository,
  type StartSessionValues,
  startHolds,
  startReadiness,
  takesPermission,
  whereChipOptions,
  whereValue,
} from '../lib/start-session';
import { StartSessionEngine } from './start-session-engine';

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
 * Defaults that change while it is open are followed until something is edited (`startHolds`).
 *
 * The choices are New session's foot row, one line under the box (`ComposerChoices`):
 * on the left the host and where on it as one chip (`whereChipOptions`), the repository,
 * the branch the worktree starts from (`branch` draws it for the picked repository) and,
 * on a host, the permission level where the agent takes one; on the right the agent,
 * model and, on a host, the effort where the model has one.
 *
 * Validated with React Hook Form's own rules: the body the API checks is built
 * from these choices (`toStartSession`), not typed into them.
 */
export function StartSessionForm({
  values,
  repositories,
  repositoriesStatus,
  repositoriesMore,
  onRepositoriesSearch,
  onRepositoryPicked,
  onManageRepositories,
  hosts,
  cloudHosts,
  places,
  online,
  offline,
  homeOffline,
  account,
  branch,
  folder,
  favourites,
  onFavouritesChange,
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
  /** How many reachable repositories the page left out. */
  repositoriesMore?: number;
  /** The typed repository search, for the API to answer. */
  onRepositoriesSearch?: (query: string) => void;
  /** The repository picked, so one found by a search stays read once the search moves on. */
  onRepositoryPicked?: (key: string | null) => void;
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
  /** The folder chip for the picked host, with no repository; null is the host's home. */
  folder: (
    hostId: string,
    value: string | null,
    onValueChange: (path: string) => void,
  ) => ReactNode;
  /** The engine picker's starred models, New session's. */
  favourites: readonly string[];
  onFavouritesChange: (favourites: string[]) => void;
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
  const picked = repositories.find((row) => row.key === repositoryId);
  const agent = useWatch({ control, name: 'agent' });
  const rule = AUTOMATION_PLACE_RULES[place];
  const { hold, queues } = startReadiness({
    place,
    promptEmpty,
    noRepository,
    folderPicked,
    hasHosts: hosts.length > 0,
    hostOnline: hostId && rule.host !== null ? online(hostId) : null,
  });
  const whereOptions = whereChipOptions({ places, hosts, cloudHosts });
  const [repositoryQuery, setRepositoryQuery] = useState('');
  const repositoryOptions = repositoryChipOptions({
    repositories,
    term: repositoryQuery,
    status: repositoriesStatus,
    hostRuns: rule.host === 'runs',
    t,
  });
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
        <ChipSelect
          value={whereValue(place, hostId)}
          onValueChange={(value) => {
            const next = parseWhere(value);
            if (!next) return;
            const leftVendor = isVendorPlace(place);
            pick('place', next.place);
            if (next.hostId && next.hostId !== hostId) {
              pick('hostId', next.hostId);
              // A folder belongs to one host.
              pick('folder', null);
            }
            const agent = agentFor(next.place, getValues('agent'));
            // A model of another agent, or of the vendor's, does not carry over.
            if (isVendorPlace(next.place)) pick('model', null);
            else if (agent !== getValues('agent') || leftVendor) {
              pick('agent', agent);
              pick('model', defaultModelFor(agent));
            }
          }}
          options={whereOptions}
          width={320}
          icon={rule.host === 'runs' ? <Cpu /> : <Cloud />}
          variant="tab"
          aria-label={t('tasks.start.where')}
          placeholder={t('tasks.start.hostPlaceholder')}
          searchPlaceholder={t('tasks.start.whereSearch')}
          emptyText={t('tasks.start.noPlaces')}
        />
        <Controller
          control={control}
          name="repository"
          render={({ field }) => (
            <ChipSelect
              value={field.value ?? NO_REPOSITORY}
              onValueChange={(value) => {
                field.onChange(value === NO_REPOSITORY ? null : value);
                onRepositoryPicked?.(value === NO_REPOSITORY ? null : value);
                // A branch belongs to one repository.
                pick('branch', null);
              }}
              options={repositoryOptions}
              onQueryChange={(query) => {
                setRepositoryQuery(query);
                onRepositoriesSearch?.(query);
              }}
              more={
                repositoriesMore
                  ? t('common.repositoryPicker.more', { count: repositoriesMore })
                  : undefined
              }
              icon={<Folder />}
              variant="tab"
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
        {noRepository && rule.host === 'runs' && hostId ? (
          <Controller
            control={control}
            name="folder"
            render={({ field }) => <>{folder(hostId, field.value, field.onChange)}</>}
          />
        ) : null}
        {picked ? (
          <Controller
            control={control}
            name="branch"
            render={({ field }) => <>{branch(picked, field.value, field.onChange)}</>}
          />
        ) : null}
        {rule.host === 'runs' && takesPermission(agent) ? (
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
            <StartSessionEngine
              control={control}
              place={place}
              favourites={favourites}
              onFavouritesChange={onFavouritesChange}
            />
          </span>
        )}
      </div>
      {hostId && rule.host === 'starts' ? account(hostId) : null}
      {hold === 'host' ? <Callout>{t('tasks.start.noHosts')}</Callout> : null}
      {hold === 'task' ? <Callout>{t('tasks.start.cloudNeedsTask')}</Callout> : null}
      {hold === 'repository' ? <Callout>{t('tasks.start.cloudNeedsRepository')}</Callout> : null}
      {hold === 'home' ? homeOffline(hostId) : null}
      {queues ? offline(hostId) : null}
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
