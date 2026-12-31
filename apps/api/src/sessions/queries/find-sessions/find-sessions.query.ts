import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { HostId, ProjectId, SessionSortDto, SessionState } from '@oppenheimer/shared';

/**
 * `state` is the **stored lifecycle**, not the derived group the sidebar shows: the
 * group is computed on read against the clock, so no index holds it and filtering on
 * it would mean reading every row.
 */
export class FindSessionsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly page: number;
  readonly limit: number;
  readonly projectId?: ProjectId;
  readonly hostId?: HostId;
  readonly state?: SessionState;
  readonly githubRepoId?: number;
  readonly agent?: string;
  readonly sort?: SessionSortDto;
  /** Opaque, from the previous page's `meta.nextCursor`. Switches off `page` and the count. */
  readonly cursor?: string;
  /** `false` leaves resolved sessions out, `true` keeps only them. */
  readonly resolved?: boolean;
  /** The session search, `SESSION_SEARCH_FIELDS` in `@oppenheimer/shared`. */
  readonly q?: string;
  /** With `q`: the term matched the reader's label for the Unassigned project. */
  readonly unassigned?: boolean;

  constructor(props: {
    scope: AccessScope;
    page: number;
    limit: number;
    projectId?: ProjectId;
    hostId?: HostId;
    state?: SessionState;
    githubRepoId?: number;
    agent?: string;
    sort?: SessionSortDto;
    cursor?: string;
    resolved?: boolean;
    q?: string;
    unassigned?: boolean;
  }) {
    super();
    this.scope = props.scope;
    this.page = props.page;
    this.limit = props.limit;
    this.projectId = props.projectId;
    this.hostId = props.hostId;
    this.state = props.state;
    this.githubRepoId = props.githubRepoId;
    this.agent = props.agent;
    this.sort = props.sort;
    this.cursor = props.cursor;
    this.resolved = props.resolved;
    this.q = props.q;
    this.unassigned = props.unassigned;
  }
}
