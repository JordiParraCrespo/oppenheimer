import { randomUUID } from 'node:crypto';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { NOW } from '../../../__tests__/bot-clock.spec-support';
import { chatgptAuthFake, providerKeySealerFake } from '../../../__tests__/bots-ports.spec-support';
import { ModelProviderResolver } from '../../../application/model-access/model-provider.resolver';
import { ChatgptSignInResponseMapper } from '../../../dtos/chatgpt-sign-in-response.mapper';
import { StartChatgptLoginCommand } from '../start-chatgpt-login.command';
import { StartChatgptLoginCommandHandler } from '../start-chatgpt-login.command-handler';

/**
 * A started ChatGPT sign-in. What breaks this: the code's life counted from
 * before ChatGPT answered, so a slow answer leaves the person less time than
 * the console says; or the sealed flow lapsing at another instant than the one shown.
 */
const sealer = providerKeySealerFake({
  isConfigured: () => true,
  seal: (plaintext) => Buffer.from(plaintext),
});

describe('StartChatgptLoginCommandHandler', () => {
  it('counts the sign-in from when ChatGPT gave the code, and seals the same end it shows', async () => {
    const clock = new FakeClock(Time.fromDate(NOW));
    const auth = chatgptAuthFake({
      requestDeviceCode: async () => {
        clock.advance(Duration.seconds(8));
        return {
          deviceAuthId: 'device-placeholder',
          userCode: 'ABCD-1234',
          verificationUrl: 'https://auth.openai.com/codex/device',
          intervalSeconds: 5,
        };
      },
    });
    const handler = new StartChatgptLoginCommandHandler(
      new ModelProviderResolver(sealer),
      auth,
      sealer,
      new ChatgptSignInResponseMapper(),
      clock,
    );

    const scope = emptyScope(randomUUID(), randomUUID());
    const login = await handler.execute(new StartChatgptLoginCommand({ scope }));

    expect(login.expiresAt).toBe('2026-12-02T10:15:08.000Z');
    expect(JSON.parse(Buffer.from(login.flowId, 'base64url').toString())).toMatchObject({
      expiresAt: Date.parse(login.expiresAt),
    });
  });
});
