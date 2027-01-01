import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import {
  ARTIFACT_CONTENT_MAX,
  ARTIFACT_FORMATS,
  ARTIFACT_TITLE_MAX,
  ARTIFACTS_PER_TURN,
  ARTIFACTS_PER_WORKSPACE_MAX,
  type BotId,
  type OrganizationId,
} from '@oppenheimer/shared';
import { z } from 'zod';
import {
  PublishArtifactCommand,
  type PublishedArtifact,
} from '../../../artifacts/commands/publish-artifact/publish-artifact.command';
import { ShareArtifactCommand } from '../../../artifacts/commands/share-artifact/share-artifact.command';
import { UnshareArtifactCommand } from '../../../artifacts/commands/unshare-artifact/unshare-artifact.command';
import type { ArtifactEntity } from '../../../artifacts/domain/artifact.entity';
import { ArtifactsErrors } from '../../../artifacts/domain/artifacts.errors';
import { FindArtifactQuery } from '../../../artifacts/queries/find-artifact/find-artifact.query';
import type { FlagEvaluatorPort } from '../../../feature-flags/application/flag-evaluator.port';
import { FLAG_EVALUATOR } from '../../../feature-flags/feature-flags.di-tokens';
import { NOT_ON_A_GITHUB_ASK } from '../../domain/channels/bot-github-answer.policy';
import { artifactShareLink } from '../../domain/messages/bot-artifact-link.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';

const publishArtifactInput = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(ARTIFACT_TITLE_MAX)
    .describe(promptText('core/tools-artifacts.publish-artifact-title')),
  format: z
    .enum(ARTIFACT_FORMATS)
    .describe(promptText('core/tools-artifacts.publish-artifact-format')),
  content: z
    .string()
    .min(1)
    .max(ARTIFACT_CONTENT_MAX)
    .describe(promptText('core/tools-artifacts.publish-artifact-content')),
  artifact_id: z.uuid().optional().describe(promptText('core/tools-artifacts.publish-artifact-id')),
});

const shareInput = z.object({
  artifact_id: z.uuid().describe(promptText('core/tools-artifacts.share-artifact-id')),
  revision: z
    .string()
    .max(64)
    .optional()
    .describe(promptText('core/tools-artifacts.share-artifact-revision')),
});

const unshareInput = z.object({
  artifact_id: z.uuid().describe(promptText('core/tools-artifacts.unshare-artifact-id')),
});

/**
 * `publish_artifact`: a bot keeps a page in its workspace's Artifacts, or
 * replaces one it published. It stays inside Oppenheimer, so it never asks
 * first: a new page is the workspace's alone, and replacing a shared page
 * closes its public link, so nothing new reaches a link unapproved; what keeps
 * a page from doing harm is where the console draws it: HTML only in the
 * visuals frame, its own origin, sandboxed, the network closed. A GitHub
 * ask, which anyone who may comment can send, is not offered it. The
 * `artifacts` flag turns the whole surface off.
 *
 * `share_artifact` opens a public link to one of the bot's own pages, which
 * anyone who has it reads: it carries the page out of Oppenheimer, so under
 * Ask and Auto it runs only from the person's yes on its card (`asks:
 * 'pinned'`), Full access sharing the page as it is when called; and
 * `artifact_sharing` turns it off. `unshare_artifact` only narrows who
 * reads a page, so it runs without asking.
 */
@Injectable()
export class BotArtifactToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'self' as const;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly config: ConfigService,
    @Inject(FLAG_EVALUATOR) private readonly flags: FlagEvaluatorPort,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'publish_artifact',
        scope: 'artifacts:write',
        notOn: [...NOT_ON_A_GITHUB_ASK],
        description: promptText('core/tools-artifacts.publish-artifact', {
          contentMax: String(ARTIFACT_CONTENT_MAX),
          artifactsPerTurn: String(ARTIFACTS_PER_TURN),
          artifactsMax: String(ARTIFACTS_PER_WORKSPACE_MAX),
        }),
        input: publishArtifactInput,
        run: async (input, context) => {
          if (!this.flags.isEnabled('artifacts', { organizationId: context.organizationId })) {
            throw new BotToolRefusal(promptText('core/tools-artifacts.off'));
          }
          if (!context.budget.take('publish_artifact', ARTIFACTS_PER_TURN)) {
            throw new BotToolRefusal(
              promptText('core/tools-artifacts.artifacts-spent', {
                artifactsPerTurn: String(ARTIFACTS_PER_TURN),
              }),
            );
          }
          const artifactId = input.artifact_id ?? null;
          let published: PublishedArtifact;
          try {
            published = await this.commandBus.execute<PublishArtifactCommand, PublishedArtifact>(
              new PublishArtifactCommand({
                organizationId: context.organizationId,
                botId: context.botId,
                artifactId,
                title: input.title,
                format: input.format,
                content: input.content,
              }),
            );
          } catch (error) {
            throw refusalOf(error, artifactId);
          }
          return promptText(publishedAnswer(published), {
            title: input.title,
            artifactId: published.artifactId,
          });
        },
      }),
      defineBotTool({
        name: 'share_artifact',
        scope: 'artifacts:write',
        notOn: [...NOT_ON_A_GITHUB_ASK],
        asks: 'pinned',
        sharesOutside: true,
        description: promptText('core/tools-artifacts.share-artifact'),
        input: shareInput,
        // Another bot's page, or one gone, raises no card; the card is for the page as it is now.
        normalize: async (input, context) => {
          const artifact = await this.ownArtifact(input.artifact_id, context);
          return { ...input, revision: artifact.revision };
        },
        summarize: async (input, context) => {
          const artifact = await this.ownArtifact(input.artifact_id, context);
          return `Share "${artifact.title}" by a public link anyone can open`;
        },
        run: async (input, context) => {
          const workspace = { organizationId: context.organizationId };
          if (!this.flags.isEnabled('artifacts', workspace)) {
            throw new BotToolRefusal(promptText('core/tools-artifacts.off'));
          }
          if (!this.flags.isEnabled('artifact_sharing', workspace)) {
            throw new BotToolRefusal(promptText('core/tools-artifacts.sharing-off'));
          }
          const artifact = await this.ownArtifact(input.artifact_id, context);
          let slug: string;
          try {
            slug = await this.commandBus.execute<ShareArtifactCommand, string>(
              new ShareArtifactCommand({
                organizationId: context.organizationId,
                artifactId: input.artifact_id,
                botId: context.botId,
                revision: input.revision ?? null,
                approvalId: context.approvalId ?? null,
              }),
            );
          } catch (error) {
            throw refusalOf(error, input.artifact_id, 'core/tools-artifacts.none-of-yours');
          }
          return promptText('core/tools-artifacts.shared', {
            title: artifact.title,
            link: artifactShareLink(this.config.getOrThrow<string>('app.frontendUrl'), slug),
          });
        },
      }),
      defineBotTool({
        name: 'unshare_artifact',
        scope: 'artifacts:write',
        notOn: [...NOT_ON_A_GITHUB_ASK],
        description: promptText('core/tools-artifacts.unshare-artifact'),
        input: unshareInput,
        run: async (input, context) => {
          const artifact = await this.ownArtifact(input.artifact_id, context);
          try {
            await this.commandBus.execute(
              new UnshareArtifactCommand({
                organizationId: context.organizationId,
                artifactId: input.artifact_id,
                botId: context.botId,
              }),
            );
          } catch (error) {
            throw refusalOf(error, input.artifact_id, 'core/tools-artifacts.none-of-yours');
          }
          return promptText('core/tools-artifacts.unshared', { title: artifact.title });
        },
      }),
    ];
  }

  /** One of the bot's own artifacts; another bot's, and one gone, refused as none. */
  private async ownArtifact(
    artifactId: string,
    context: { organizationId: OrganizationId; botId: BotId },
  ): Promise<ArtifactEntity> {
    const artifact = await this.queryBus
      .execute<FindArtifactQuery, ArtifactEntity>(
        new FindArtifactQuery(context.organizationId, artifactId),
      )
      .catch((error: unknown) => {
        throw refusalOf(error, artifactId, 'core/tools-artifacts.none-of-yours');
      });
    if (!artifact.isPublishedBy(context.botId)) {
      throw new BotToolRefusal(promptText('core/tools-artifacts.none-of-yours', { artifactId }));
    }
    return artifact;
  }
}

/** What the model reads when the publish is refused: the two it can act on, in its words. */
function refusalOf(
  error: unknown,
  artifactId: string | null,
  notFound:
    | 'core/tools-artifacts.not-found'
    | 'core/tools-artifacts.none-of-yours' = 'core/tools-artifacts.not-found',
): unknown {
  if (!(error instanceof AppError)) return error;
  if (error.code === ArtifactsErrors.ARTIFACT_NOT_FOUND.code) {
    return new BotToolRefusal(promptText(notFound, { artifactId: artifactId ?? '' }));
  }
  if (error.code === ArtifactsErrors.ARTIFACT_CHANGED.code) {
    return new BotToolRefusal(promptText('core/tools-artifacts.changed'));
  }
  if (error.code === ArtifactsErrors.TOO_MANY_ARTIFACTS.code) {
    return new BotToolRefusal(
      promptText('core/tools-artifacts.too-many', {
        artifactsMax: String(ARTIFACTS_PER_WORKSPACE_MAX),
      }),
    );
  }
  return error;
}

function publishedAnswer(published: PublishedArtifact) {
  if (published.unshared) return 'core/tools-artifacts.revised-unshared';
  return published.revised ? 'core/tools-artifacts.revised' : 'core/tools-artifacts.published';
}
