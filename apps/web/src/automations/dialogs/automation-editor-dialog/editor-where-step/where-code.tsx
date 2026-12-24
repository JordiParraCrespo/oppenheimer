import {
  Button,
  FieldSelect,
  FieldSelectGroup,
  FieldSelectRow,
} from '@oppenheimer/design-system-web';
import { Boxes, GitBranch } from '@oppenheimer/design-system-web/icons';
import { repositoryKey, shortName } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import type { AutomationDraft } from '../lib/automation-draft';
import { type ProjectRead, useProjectChoice } from './hooks/use-project-choice';
import type { WherePatch } from './lib/where-patch';
import { ProjectPlaceholder } from './project-placeholder';

/**
 * Code, the first card of Where it runs: the project and which of its
 * repositories. A run clones only from the project, so the repositories
 * offered are the project's; a new project starts with none picked.
 */
export function WhereCode({
  draft,
  projectRead,
  onChange,
}: {
  draft: Pick<AutomationDraft, 'projectId' | 'repositoryKeys'>;
  projectRead: ProjectRead;
  onChange: (patch: WherePatch) => void;
}) {
  const { t } = useTranslation();
  const choice = useProjectChoice(draft.projectId, projectRead);
  const project = projectRead.data;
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

  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow">{t('automations.editor.code')}</span>
      <FieldSelectGroup>
        <FieldSelectRow icon={<Boxes />} label={t('automations.editor.project')}>
          <FieldSelect
            variant="quiet"
            aria-label={t('automations.editor.project')}
            placeholder={<ProjectPlaceholder unread={choice.unread} />}
            searchPlaceholder={t('automations.editor.searchProjects')}
            emptyText={(query) => t('automations.editor.noMatch', { query })}
            value={draft.projectId}
            search={{
              onQueryChange: choice.search,
              loading: choice.loading,
              loadingText: t('common.projectPicker.loading'),
              more:
                choice.more > 0
                  ? t('common.projectPicker.more', { count: choice.more })
                  : undefined,
            }}
            failed={
              choice.failed ? (
                <>
                  {t('common.projectPicker.failed')}
                  <Button size="sm" variant="outline" onClick={choice.retry}>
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
            options={choice.projects.map((row) => ({
              value: row.id,
              label: row.name,
              description:
                row.repositories.map((repository) => repository.fullName).join(', ') ||
                t('automations.editor.noRepositories'),
            }))}
            onValueChange={(projectId) => {
              // Picking the project already picked keeps its repositories.
              if (projectId === draft.projectId) return;
              const next = choice.projects.find((row) => row.id === projectId);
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
  );
}
