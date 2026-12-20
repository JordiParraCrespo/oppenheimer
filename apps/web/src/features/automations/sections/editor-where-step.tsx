import {
  Button,
  FieldDescription,
  FieldSelect,
  FieldSelectGroup,
  FieldSelectRow,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Bot, Boxes, Cloud, Cpu, GitBranch, Layers } from '@oppenheimer/design-system-web/icons';
import { repositoryKey, shortName } from '@oppenheimer/frontend-consumer';
import {
  useCloudAgentModels,
  useCloudAgentStatus,
  useHosts,
  useProject,
  useProjectPicker,
} from '@oppenheimer/frontend-consumer/react';
import { CODING_AGENTS, type CodingAgentId } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_PLACES,
  type AutomationPlace,
  isVendorPlace,
} from '@oppenheimer/shared/automations';
import { useTranslation } from 'react-i18next';
import {
  AUTOMATION_AGENTS,
  type AutomationDraft,
  isAutomationAgent,
  placeOptions,
  placePatch,
} from '../lib/automation-draft';

const DEFAULT_MODEL = '__default__';

type WherePatch = Partial<
  Pick<AutomationDraft, 'projectId' | 'repositoryKeys' | 'place' | 'hostId' | 'agent' | 'model'>
>;

function isAutomationPlace(value: string): value is AutomationPlace {
  return (AUTOMATION_PLACES as readonly string[]).includes(value);
}

/**
 * The editor's Where it runs step: Code (the project and which of its
 * repositories), then Runs on (where — a host, Claude Code's cloud from a
 * host, or Cursor's cloud with no host — then the host, the agent and its
 * model, as far as that place has them), each a hairline card of rows with
 * the pick on the right. Cursor is offered once the reader has a key for it. A run clones only from
 * the project, so the repositories offered are the project's; a new project
 * starts with none picked. The projects are the API's answer to what is
 * typed, and the picked one is read by its id, so it is named whatever page
 * it is on.
 */
export function EditorWhereStep({
  draft,
  onChange,
}: {
  draft: AutomationDraft;
  onChange: (patch: WherePatch) => void;
}) {
  const { t } = useTranslation();
  const picker = useProjectPicker(t('projects.unassigned'));
  const projectRead = useProject(draft.projectId ?? undefined);
  const project = projectRead.data;
  // The picked project's read: until it answers the field cannot name it, and a failure is said.
  const projectUnread = draft.projectId !== null && project === undefined;
  // The picked project, read by its id, then the API's answer to what is typed.
  const projects = [...(project ? [project] : []), ...picker.items].filter(
    (row, index, all) =>
      !row.isUnassigned && all.findIndex((other) => other.id === row.id) === index,
  );
  const { data: hosts = [] } = useHosts();
  const repositoryOptions = (project?.repositories ?? []).map((repository) => ({
    value: repositoryKey({
      installationId: repository.installationId,
      githubRepoId: repository.githubRepoId,
    }),
    // Named without its owner, as the project entity names it; the list keeps
    // the full name under it.
    label: shortName(repository.fullName),
    description: repository.fullName,
  }));
  const rule = AUTOMATION_PLACE_RULES[draft.place];
  const vendor = isVendorPlace(draft.place) ? draft.place : null;
  const { data: cloudStatus } = useCloudAgentStatus();
  const connected = (provider: string) =>
    cloudStatus?.providers.some((row) => row.id === provider && row.connected) ?? false;
  // A vendor's own models, once there is a key to ask with; any vendor reads the same way.
  const { data: vendorModels = [] } = useCloudAgentModels(
    vendor ?? 'cursor',
    vendor !== null && connected(vendor),
  );
  const models = vendor
    ? vendorModels
    : isAutomationAgent(draft.agent)
      ? CODING_AGENTS[draft.agent].models
      : [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="eyebrow">{t('automations.editor.code')}</span>
        <FieldSelectGroup>
          <FieldSelectRow icon={<Boxes />} label={t('automations.editor.project')}>
            <FieldSelect
              variant="quiet"
              aria-label={t('automations.editor.project')}
              placeholder={
                projectUnread && projectRead.isError ? (
                  t('common.projectPicker.unread')
                ) : projectUnread && projectRead.isPending ? (
                  <Skeleton shape="sm" className="h-3 w-24" />
                ) : (
                  t('automations.editor.chooseProject')
                )
              }
              searchPlaceholder={t('automations.editor.searchProjects')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.projectId}
              search={{
                onQueryChange: picker.search,
                loading: picker.loading || (projectUnread && projectRead.isPending),
                loadingText: t('common.projectPicker.loading'),
                more:
                  picker.more > 0
                    ? t('common.projectPicker.more', { count: picker.more })
                    : undefined,
              }}
              failed={
                picker.failed || (projectUnread && projectRead.isError) ? (
                  <>
                    {t('common.projectPicker.failed')}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (picker.failed) picker.retry();
                        if (projectRead.isError) void projectRead.refetch();
                      }}
                    >
                      {t('common.retry')}
                    </Button>
                  </>
                ) : undefined
              }
              meta={
                project
                  ? t('automations.editor.repoCount', { count: project.repositories.length })
                  : undefined
              }
              options={projects.map((row) => ({
                value: row.id,
                label: row.name,
                description:
                  row.repositories.map((repository) => repository.fullName).join(', ') ||
                  t('automations.editor.noRepositories'),
              }))}
              onValueChange={(projectId) => {
                // Picking the project already picked keeps its repositories.
                if (projectId === draft.projectId) return;
                const next = projects.find((row) => row.id === projectId);
                onChange({
                  projectId,
                  repositoryKeys: [],
                  ...(next?.defaultHostId ? { hostId: next.defaultHostId } : {}),
                });
              }}
            />
          </FieldSelectRow>
          <FieldSelectRow icon={<GitBranch />} label={t('automations.editor.repositories')}>
            <FieldSelect
              variant="quiet"
              multiple
              aria-label={t('automations.editor.repositories')}
              searchPlaceholder={t('automations.editor.searchRepositories')}
              placeholder={t('automations.editor.chooseRepositories')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.repositoryKeys}
              options={repositoryOptions}
              onValueChange={(repositoryKeys) => {
                // One is required: the last cannot be unpicked.
                if (repositoryKeys.length) onChange({ repositoryKeys });
              }}
            />
          </FieldSelectRow>
        </FieldSelectGroup>
      </div>

      <div className="flex flex-col gap-2">
        <span className="eyebrow">{t('automations.editor.runsOn')}</span>
        <FieldSelectGroup>
          <FieldSelectRow icon={<Cloud />} label={t('automations.editor.runsIn')}>
            <FieldSelect
              variant="quiet"
              aria-label={t('automations.editor.runsIn')}
              placeholder={t('automations.editor.placeHost')}
              searchPlaceholder={t('automations.editor.runsIn')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.place}
              options={placeOptions(t, connected, draft.place)}
              onValueChange={(place) => {
                if (!isAutomationPlace(place)) return;
                onChange(placePatch(draft, place, project?.defaultHostId ?? hosts[0]?.id ?? null));
              }}
            />
          </FieldSelectRow>
          {rule.host === null ? null : (
            <FieldSelectRow
              icon={<Cpu />}
              label={
                rule.host === 'starts'
                  ? t('automations.editor.startedFrom')
                  : t('automations.editor.host')
              }
            >
              <FieldSelect
                variant="quiet"
                aria-label={t('automations.editor.host')}
                placeholder={t('automations.editor.chooseHost')}
                searchPlaceholder={t('automations.editor.searchHosts')}
                emptyText={(query) => t('automations.editor.noMatch', { query })}
                value={draft.hostId}
                // The account a cloud run goes out on is the picked host's.
                meta={
                  rule.host === 'starts'
                    ? (hosts.find((host) => host.id === draft.hostId)?.details.claudeAccount ??
                      undefined)
                    : undefined
                }
                options={hosts.map((host) => {
                  // In Claude Code's cloud, the account a run goes out on is the
                  // host's; a host that is online and cannot start one is shown, off.
                  const cannot =
                    rule.host === 'starts' &&
                    host.online &&
                    host.details.startsCloud['claude-code'] === false;
                  return {
                    value: host.id,
                    label: host.name,
                    disabled: cannot,
                    description: cannot
                      ? t('automations.editor.cannotStartCloud')
                      : rule.host === 'starts'
                        ? (host.details.claudeAccount ?? t('automations.editor.accountUnknown'))
                        : host.summary,
                  };
                })}
                onValueChange={(hostId) => onChange({ hostId })}
              />
            </FieldSelectRow>
          )}
          {rule.agent === null ? (
            <FieldSelectRow icon={<Bot />} label={t('automations.editor.agent')}>
              <FieldSelect
                variant="quiet"
                aria-label={t('automations.editor.agent')}
                searchPlaceholder={t('automations.editor.searchAgents')}
                placeholder={t('automations.editor.chooseAgent')}
                emptyText={(query) => t('automations.editor.noMatch', { query })}
                value={draft.agent}
                options={AUTOMATION_AGENTS.map((agent) => ({
                  value: agent,
                  label: CODING_AGENTS[agent].label,
                }))}
                onValueChange={(agent) =>
                  onChange({
                    agent: agent as CodingAgentId,
                    ...(agent !== draft.agent ? { model: null } : {}),
                  })
                }
              />
            </FieldSelectRow>
          ) : null}
          <FieldSelectRow icon={<Layers />} label={t('automations.editor.model')}>
            <FieldSelect
              variant="quiet"
              aria-label={t('automations.editor.model')}
              searchPlaceholder={t('automations.editor.searchModels')}
              placeholder={t('automations.editor.chooseModel')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.model ?? DEFAULT_MODEL}
              options={[
                {
                  value: DEFAULT_MODEL,
                  label: vendor
                    ? t('automations.editor.vendorDefault')
                    : t('automations.editor.agentDefault'),
                },
                ...models.map((model) => ({ value: model.id, label: model.label })),
              ]}
              onValueChange={(model) => onChange({ model: model === DEFAULT_MODEL ? null : model })}
            />
          </FieldSelectRow>
        </FieldSelectGroup>
      </div>
      <FieldDescription>
        {rule.host === 'runs'
          ? t('automations.editor.branchHint')
          : t('automations.editor.cloudHint')}
      </FieldDescription>
    </div>
  );
}
