import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import type { UtilityLlmPort } from '../../bots/application/utility-llm.port';
import { UTILITY_LLM } from '../../bots/bots.di-tokens';
import type { PullRequestAddress } from '../../github/application/pull-request-access.port';
import type { PullRequestReadPort } from '../../github/application/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../github/github.di-tokens';
import {
  briefRequest,
  type PullRequestBriefText,
  parseModelBrief,
} from '../domain/pull-request-brief.policy';

/** A brief describes one commit, so it is kept until long after anyone reads that commit. */
const BRIEF_TTL_SECONDS = 14 * 24 * 60 * 60;
/** A card waits this long for the model before the description stands in. */
const BRIEF_TIMEOUT_MS = 20_000;

/**
 * The model's brief of a pull request's head commit, or null when there is no
 * model or it gave none: the caller then reads the description instead. The
 * model is the workspace's utility model (`UTILITY_LLM`): its own provider,
 * the server's, or none, which sends nothing.
 *
 * Written once per head commit and kept (`pull-brief:` in the cache), so a
 * deck walked twice, or by a second tab, asks the model once. The key names
 * the workspace: a brief quotes private code, and the read that reaches this
 * resolver has already proved the caller may see the pull request. A failure
 * is not kept, so the next card view asks again.
 */
@Injectable()
export class PullRequestBriefResolver {
  private readonly logger = new Logger(PullRequestBriefResolver.name);

  constructor(
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    @Inject(UTILITY_LLM) private readonly utility: UtilityLlmPort,
    private readonly cache: CacheService,
  ) {}

  async modelBrief(
    scope: AccessScope,
    address: PullRequestAddress,
    pull: { title: string; body: string; headSha: string },
  ): Promise<PullRequestBriefText | null> {
    if (!scope.organizationId) return null;
    const utility = await this.utility.for(scope.organizationId, new Date());
    if (!utility) return null;
    const key = `pull-brief:${scope.organizationId}:${address.githubRepoId}:${address.number}:${pull.headSha}`;
    try {
      return await this.cache.getOrSet(key, BRIEF_TTL_SECONDS, async () => {
        const files = await this.reads.files(scope, address);
        const request = briefRequest({ title: pull.title, body: pull.body, files });
        // A bot engine takes no sampling settings; the answer's shape is asked for in its prompt.
        const { temperature, maxTokens, ...unsampled } = request;
        const completion = await utility.llm.complete({
          ...(utility.sampling ? request : unsampled),
          ...(utility.model ? { model: utility.model } : {}),
          timeoutMs: BRIEF_TIMEOUT_MS,
        });
        const brief = parseModelBrief(completion.text);
        if (!brief) throw new Error('the model answered something that is not a brief');
        return brief;
      });
    } catch (error) {
      this.logger.warn({
        message: 'No model brief; the description stands in',
        githubRepoId: address.githubRepoId,
        number: address.number,
        reason: (error as Error).message,
      });
      return null;
    }
  }
}
