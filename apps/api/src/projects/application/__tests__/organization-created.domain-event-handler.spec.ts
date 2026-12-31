import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { OrganizationCreatedDomainEvent } from '../../../organizations/domain/events/organization-created.domain-event';
import { projectRepositoryFake } from '../../__tests__/project-repository.spec-support';
import { OrganizationCreatedDomainEventHandler } from '../event-handlers/organization-created.domain-event-handler';

/** Where `@OnEvent` records its listeners; `@nestjs/event-emitter` does not export the key. */
const EVENT_LISTENER_METADATA = 'EVENT_LISTENER_METADATA';

describe('OrganizationCreatedDomainEventHandler', () => {
  // What breaks this: a failure swallowed, which leaves the workspace without the project.
  it('lets a failure reach the outbox relay, which retries the delivery', () => {
    expect(
      Reflect.getMetadata(
        EVENT_LISTENER_METADATA,
        OrganizationCreatedDomainEventHandler.prototype.handle,
      ),
    ).toEqual([{ event: OrganizationCreatedDomainEvent.name, options: { suppressErrors: false } }]);
  });

  it('gives the organization of the event its Unassigned project', async () => {
    const projects = projectRepositoryFake({ provisionUnassigned: async () => undefined });
    await new OrganizationCreatedDomainEventHandler(projects).handle({
      aggregateId: testId('org-1'),
    });
    expect(projects.provisionUnassigned).toHaveBeenCalledWith('org-1');
  });
});
