import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import {
  chatgptSecretOf,
  chatgptTokensOf,
  loginFlowOf,
  loginFlowText,
} from '../application/model-access/chatgpt-sign-in.factory';

/**
 * The two sealed shapes of a ChatGPT sign-in read back as they were written,
 * and anything else (a plain API key, a sign-in missing its account or its
 * workspace) reads as none, so a turn or a poll never runs on half a sign-in.
 */
describe('a sealed ChatGPT sign-in', () => {
  const tokens = {
    accessToken: 'access-placeholder',
    refreshToken: 'refresh-placeholder',
    expiresAt: new Date('2026-10-20T08:00:00.000Z'),
    accountId: 'account-placeholder',
  };

  it('reads back the tokens it sealed, and refuses a secret that is not a sign-in', () => {
    expect(chatgptTokensOf(chatgptSecretOf(tokens))).toEqual(tokens);
    expect(chatgptTokensOf('sk-a-plain-api-key')).toBeNull();
    expect(chatgptTokensOf(JSON.stringify({ ...tokens, accountId: '' }))).toBeNull();
  });

  it('reads back a sign-in in progress, and refuses one missing its workspace', () => {
    const flow = {
      deviceAuthId: 'device-placeholder',
      userCode: 'ABCD-1234',
      organizationId: newId<OrganizationId>(),
      expiresAt: new Date('2026-10-15T12:15:00.000Z'),
      intervalSeconds: 5,
    };
    expect(loginFlowOf(loginFlowText(flow))).toEqual(flow);
    const { organizationId: _, ...withoutWorkspace } = flow;
    expect(loginFlowOf(JSON.stringify({ ...withoutWorkspace, expiresAt: 1 }))).toBeNull();
  });
});
