import { useRunsFilters } from './hooks/use-runs-filters';
import { RunsAutomationFacet } from './runs-automation-facet';
import { RunsProjectFacet } from './runs-project-facet';

/**
 * The workspace-wide runs list's Automation and Project facets; an
 * automation's own page has neither, so `RunsTable` renders this only on the
 * Runs tab. Neither facet's reads suspend: the runs beside them do not wait on
 * a facet. A read that fails says so in its picker, with Try again, under
 * "All" and whatever options it still has.
 */
export function RunsFacets() {
  const { state, setAutomation, setProject } = useRunsFilters({});

  return (
    <>
      <RunsAutomationFacet value={state.automation} onChange={setAutomation} />
      <RunsProjectFacet value={state.project} onChange={setProject} />
    </>
  );
}
