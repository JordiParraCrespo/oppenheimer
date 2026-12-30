import { Inject, Injectable } from '@nestjs/common';
import type { WatchedSubjectsPort } from '../../../inbound-events/application/watched-subjects.port';
import type { WatchedSubject } from '../../../inbound-events/domain/watched-subject.types';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';

/** The subjects live, unpaused triggers of a source listen on, answered to the sources that must watch them. */
@Injectable()
export class AutomationWatchedSubjects implements WatchedSubjectsPort {
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
  ) {}

  findWatchedSubjects(
    ...[source, only]: Parameters<WatchedSubjectsPort['findWatchedSubjects']>
  ): Promise<WatchedSubject[]> {
    return this.automations.findWatchedSubjects(source, only);
  }
}
