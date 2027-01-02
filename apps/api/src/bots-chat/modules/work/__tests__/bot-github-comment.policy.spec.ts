import { AppError } from '@oppenheimer/backend-core';
import { GithubErrors } from '../../../../github/domain/github.errors';
import { BotToolUnconfirmed } from '../../../application/tools/bot-tool.factory';
import { postGithubComment } from '../application/github/bot-github-comment.policy';

/** What a bot is told of a comment whose request failed: whether it may be on GitHub. */
describe('postGithubComment', () => {
  const failing = (extensions: Record<string, unknown>) =>
    postGithubComment({}, async () => {
      throw new AppError(GithubErrors.UPSTREAM_FAILED, { extensions });
    });

  // What breaks this: a token that could not be renewed read as an answer that
  // was lost, so the bot says a comment it never sent may be there.
  it('reports a comment that was never sent as failed', async () => {
    await expect(failing({ sent: false })).rejects.toMatchObject({
      code: GithubErrors.UPSTREAM_FAILED.code,
    });
  });

  it.each([{}, { upstreamStatus: null }, { upstreamStatus: 502 }])(
    'never reports one whose answer was lost as failed (%o)',
    async (extensions) => {
      await expect(failing(extensions)).rejects.toBeInstanceOf(BotToolUnconfirmed);
    },
  );
});
