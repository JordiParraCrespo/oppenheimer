import { AppError } from '@oppenheimer/backend-core';
import { GithubErrors } from '../../../../../github/domain/github.errors';
import {
  type BotToolRunContext,
  BotToolUnconfirmed,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/**
 * Posts a comment on GitHub, which takes no key that would make a second
 * request the same comment: the write is claimed right before it is sent, and
 * one whose answer was lost is never read back as a comment that was not
 * posted, since a bot told that would post it again.
 */
export async function postGithubComment<Posted>(
  context: Pick<BotToolRunContext, 'startWrite'>,
  post: () => Promise<Posted>,
): Promise<Posted> {
  await context.startWrite?.();
  try {
    return await post();
  } catch (error) {
    if (isRefusal(error)) throw error;
    throw new BotToolUnconfirmed(promptText('github/tools.comment-unconfirmed'), { cause: error });
  }
}

/**
 * Whether a failure says GitHub did not take the comment: one of our own
 * errors, raised for a request that was never sent (`sent: false` where the
 * code alone does not say so) or that GitHub answered with a 4xx. No answer, a 5xx, an answer that cannot be read and anything
 * unforeseen say nothing either way.
 */
function isRefusal(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  if (error.code !== GithubErrors.UPSTREAM_FAILED.code) return true;
  const { upstreamStatus, sent } = error.extensions;
  if (sent === false) return true;
  return typeof upstreamStatus === 'number' && upstreamStatus >= 400 && upstreamStatus < 500;
}
