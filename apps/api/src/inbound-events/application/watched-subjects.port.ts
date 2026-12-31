import type { OrganizationId } from '@oppenheimer/shared';
import type { ExternalTriggerSource } from '@oppenheimer/shared/automations';
import type { WatchedSubject } from '../domain/watched-subject.types';

/**
 * What a source must watch: every subject a live trigger of that source listens
 * on, with the filters those triggers narrow by. With `only`, that one subject
 * of one workspace, or nothing: how a pushed source (Slack) decides whether a
 * message is kept at all. A system read, for a source's poll or endpoint, which
 * have no caller.
 *
 * A source asks through `WATCHED_SUBJECTS`; the module that owns the triggers
 * answers, contributed with `InboundEventsModule.contributeWatchedSubjects`, so
 * neither imports the other. Read when asked, never cached: a routine paused a
 * moment ago watches nothing.
 */
export interface WatchedSubjectsPort {
  findWatchedSubjects(
    source: ExternalTriggerSource,
    only?: { organizationId: OrganizationId; subjectRef: string },
  ): Promise<WatchedSubject[]>;
}
