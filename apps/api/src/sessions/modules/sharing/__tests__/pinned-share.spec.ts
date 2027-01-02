import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { apiTokenContext } from '../../../../api-tokens/__tests__/credential-context.spec-support';
import { IssueSharedAttachTicketHttpController } from '../commands/issue-shared-attach-ticket/issue-shared-attach-ticket.http.controller';
import { FindSharedSessionHttpController } from '../queries/find-shared-session/find-shared-session.http.controller';

/**
 * The two routes that open a share by its address name no organization, so the
 * guard has none to compare: what the credential is pinned to has to travel
 * with the request. Breaks if either route drops it.
 */

const viewer = { userId: testId<UserId>('u-guest'), email: 'ada@example.com', emailVerified: true };
const resourceScope = { organizationIds: [testId<OrganizationId>('org-1')] };
const scope = apiTokenContext({ resourceScope });
const body = { slug: 'an-address' };

describe('a credential pinned to an organization, on the routes that open a share', () => {
  it('reaches the lookup and the ticket with its pin, and a browser session with none', async () => {
    const sent = vi.fn(async (_message: unknown) => undefined);
    const lookup = new FindSharedSessionHttpController(queryBusFake(sent));
    const ticket = new IssueSharedAttachTicketHttpController(commandBusFake(sent));

    await lookup.lookup(body, viewer, scope);
    await ticket.issue(body, viewer, scope);
    await ticket.issue(body, viewer, null);

    expect(sent.mock.calls.map(([message]) => message)).toMatchObject([
      { slug: body.slug, viewer, resourceScope },
      { slug: body.slug, viewer, resourceScope },
      { slug: body.slug, resourceScope: undefined },
    ]);
  });
});
