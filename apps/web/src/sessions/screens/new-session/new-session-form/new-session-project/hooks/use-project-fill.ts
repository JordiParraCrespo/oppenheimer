import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { useHostsSnapshot } from '@oppenheimer/frontend-consumer/react';
import { onlyFields, type ProjectFilled } from '../../../../../lib/new-session-draft';
import { projectPrefill } from '../../../../../lib/session-options';
import { useNewSessionDraft } from '../../hooks/use-new-session-form';

/**
 * Files the draft under a project and offers the chips `fields` of its
 * defaults. The hosts are read only at pick time, so a host refetch does not
 * re-render the chip.
 */
export function useProjectFill(file: (projectId: string) => void) {
  const { setValue, getValues } = useNewSessionDraft();
  const hosts = useHostsSnapshot();

  return (next: ProjectEntity, fields: readonly ProjectFilled[]) => {
    file(next.id);
    // A folder session only files itself under the project: it clones none of
    // its repositories, and its host and agent are already the folder's.
    if (getValues('where') === 'folder') return;
    const prefill = onlyFields(
      projectPrefill(
        next,
        (hosts() ?? []).map((host) => host.id),
      ),
      fields,
    );
    if (prefill.hostId !== undefined) setValue('hostId', prefill.hostId);
    if (prefill.scope !== undefined) {
      setValue('scope', prefill.scope);
      setValue('scopeChosen', false);
    }
    if (prefill.agent !== undefined) setValue('agent', prefill.agent);
    if (prefill.model !== undefined) setValue('model', prefill.model);
  };
}
