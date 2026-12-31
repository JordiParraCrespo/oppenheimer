import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { BotAttachment } from '@oppenheimer/shared';
import { z } from 'zod';
import {
  FindSessionSharedPreviewQuery,
  type SessionSharedPreviewRead,
} from '../../../../../sessions/queries/find-session-shared-preview/find-session-shared-preview.query';
import type { BotShownImagesPort } from '../../../../application/messages/bot-shown-images.port';
import {
  type BotToolAnswer,
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import { BOT_SHOWN_IMAGES } from '../../../../bots-chat.di-tokens';
import { isShowableSharedFile } from '../../../../domain/messages/bot-shared-file.policy';
import {
  IMAGES_SPENT,
  SHOWN_IMAGES_PER_TURN,
} from '../../../../domain/messages/bot-shown-image.policy';
import { failedBecause } from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, RUNNER_TOO_OLD_ADVICE } from '../../../../domain/tools/bot-tool-text.policy';

/**
 * A file a session's agent shared, shown to the person under the bot's reply:
 * `show_session_file`. The bytes live on the host, so the sessions module asks
 * the runner for the JPEG preview it kept when the file was shared, and the
 * preview is stored as the chat's own image, as `show_image` stores one from
 * the web, and counts against the same images per turn. Only an image with a
 * preview can be shown; for any other file the tool says so, and the file stays
 * on the host.
 */
@Injectable()
export class BotSessionFileToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'sessions' as const;

  constructor(
    private readonly queryBus: QueryBus,
    @Inject(BOT_SHOWN_IMAGES) private readonly shownImages: BotShownImagesPort,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'show_session_file',
        scope: 'sessions:read',
        description: promptText('sessions/tools-file.show-session-file', {
          shownImagesPerTurn: String(SHOWN_IMAGES_PER_TURN),
        }),
        input: z.object({
          session_id: z
            .uuid()
            .describe(promptText('sessions/tools-file.show-session-file-session-id')),
          file_id: z
            .string()
            .min(1)
            .max(64)
            .describe(promptText('sessions/tools-file.show-session-file-file-id')),
        }),
        run: async (input, context) => {
          const read = await this.queryBus.execute<
            FindSessionSharedPreviewQuery,
            SessionSharedPreviewRead
          >(
            new FindSessionSharedPreviewQuery({
              scope: context.owner,
              sessionId: input.session_id,
              fileId: input.file_id,
            }),
          );
          if (read.kind !== 'preview') return notShown(read, input.file_id);
          if (!isShowableSharedFile(read.file))
            return notShown({ kind: 'no_preview', file: read.file }, input.file_id);
          if (!context.budget.take('show_image', SHOWN_IMAGES_PER_TURN)) {
            return {
              content: promptText('sessions/tools-file.show-session-file-refused-turn-has', {
                shownImagesPerTurn: String(SHOWN_IMAGES_PER_TURN),
              }),
              outcome: failedBecause(IMAGES_SPENT),
            };
          }
          const shown = await this.store(Buffer.from(read.data, 'base64'), read.file.name, context);
          return {
            content: promptText('sessions/tools-file.show-session-file-content', {
              name: shown.name,
              name2: read.file.name,
            }),
            images: [shown],
          };
        },
      }),
    ];
  }

  /** The preview kept as the chat's own image, named for the file the agent shared. */
  private async store(
    bytes: Buffer,
    name: string,
    context: BotToolCallContext,
  ): Promise<BotAttachment> {
    return this.shownImages.store({
      organizationId: context.organizationId,
      botId: context.botId,
      bytes,
      mimeType: 'image/jpeg',
      extension: 'jpg',
      name: cut(name, 200),
    });
  }
}

type NotShown = Exclude<SessionSharedPreviewRead, { kind: 'preview' }>;

/** Why no image was shown, for the person's chat. */
const NOT_SHOWN: Record<NotShown['kind'], string> = {
  unknown_file: 'The session lists no such file',
  no_preview: 'The file is not an image that can be shown',
  host_offline: 'The session’s host is offline',
  not_supported: 'The runner on the session’s host is too old for this',
  timed_out: 'The session’s host did not answer in time',
  gone: 'The host could not give the file',
};

const notShown = (read: NotShown, fileId: string): BotToolAnswer => ({
  content: refusalOf(read, fileId),
  outcome: failedBecause(NOT_SHOWN[read.kind]),
});

/** Why nothing was shown, in words the model passes on or acts on. */
function refusalOf(read: NotShown, fileId: string) {
  switch (read.kind) {
    case 'unknown_file':
      return promptText('sessions/tools-file.refusal-of-refused-session-lists', { fileId });
    case 'no_preview':
      return promptText('sessions/tools-file.refusal-of-refused-image-host', {
        name: read.file.name,
        mediaType: read.file.mediaType,
      });
    case 'host_offline':
      return promptText('sessions/tools-file.refusal-of-shown-sessions-host', {
        name: read.file.name,
      });
    case 'not_supported':
      return promptText('sessions/tools-file.not-shown-runner-too-old', {
        runnerTooOldAdvice: RUNNER_TOO_OLD_ADVICE,
      });
    case 'timed_out':
      return promptText('sessions/tools-file.not-shown-timed-out', {
        name: read.file.name,
      });
    case 'gone':
      return promptText('sessions/tools-file.refusal-of-shown-host-longer', {
        name: read.file.name,
        code: read.code,
      });
  }
}
