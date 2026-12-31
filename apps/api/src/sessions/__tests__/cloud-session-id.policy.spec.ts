import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { cloudSessionIdOf } from '../domain/cloud/cloud-session-id.policy';

const OWNER = { organizationId: testId<OrganizationId>('org-1'), userId: testId<UserId>('user-1') };
const CHECKOUT = { installationId: 'installation-1', githubRepoId: 7 };
const ASK = { provider: 'cursor', prompt: 'Fix the login page', checkout: CHECKOUT };

describe('cloudSessionIdOf', () => {
  // What breaks this: a part left out, which answers one person or request with another's agent.
  it.each([
    ['workspace', cloudSessionIdOf({ ...OWNER, organizationId: testId('org-2') }, 'key', ASK)],
    ['person', cloudSessionIdOf({ ...OWNER, userId: testId('user-2') }, 'key', ASK)],
    ['key', cloudSessionIdOf(OWNER, 'other', ASK)],
    ['prompt', cloudSessionIdOf(OWNER, 'key', { ...ASK, prompt: 'Fix the footer' })],
    ['model', cloudSessionIdOf(OWNER, 'key', { ...ASK, model: 'composer-2.5' })],
    [
      'repository',
      cloudSessionIdOf(OWNER, 'key', { ...ASK, checkout: { ...CHECKOUT, githubRepoId: 8 } }),
    ],
    [
      'branch',
      cloudSessionIdOf(OWNER, 'key', { ...ASK, checkout: { ...CHECKOUT, baseBranch: 'next' } }),
    ],
  ])('gives another %s another id', (_part, id) => {
    expect(id).not.toBe(cloudSessionIdOf(OWNER, 'key', ASK));
  });
});
