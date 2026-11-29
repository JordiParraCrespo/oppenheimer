import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ExternalTriggerSource } from '@oppenheimer/shared/automations';

/**
 * What a polled source must watch: every subject a
 * live trigger of that source listens on, with the filters those triggers
 * narrow by. With `only`, that one subject of one workspace, or nothing: how
 * a pushed source (Slack) decides whether a message is kept at all. A system
 * read, for the poll or the source's endpoint, which have no caller.
 */
export class FindWatchedSubjectsQuery extends QueryBase {
  readonly source: ExternalTriggerSource;
  readonly only?: { organizationId: string; subjectRef: string };

  constructor(props: {
    source: ExternalTriggerSource;
    only?: { organizationId: string; subjectRef: string };
  }) {
    super();
    this.source = props.source;
    this.only = props.only;
  }
}
