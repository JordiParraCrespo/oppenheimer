import { Inject, Injectable } from '@nestjs/common';
import {
  BOT_IMAGE_MAX_BYTES,
  BOT_MESSAGE_IMAGES_MAX,
  type BotAttachment,
} from '@oppenheimer/shared';
import { SESSION_FILE_TYPES, sniffSessionFile } from '@oppenheimer/shared/protocol';
import { z } from 'zod';
import type { BotShownImagesPort } from '../../../application/messages/bot-shown-images.port';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  defineBotTool,
  notDone,
} from '../../../application/tools/bot-tool.factory';
import { BOT_SHOWN_IMAGES } from '../../../bots-chat.di-tokens';
import { isBotImageMimeType } from '../../../domain/messages/bot-attachment.entity';
import {
  IMAGES_SPENT,
  SHOWN_IMAGES_PER_TURN,
  shownImageName,
} from '../../../domain/messages/bot-shown-image.policy';
import { failedBecause } from '../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import {
  PAGE_FIND_MAX,
  PAGE_FIND_PASSAGES_MAX,
  webFetchAnswer,
} from '../domain/web-page-find.policy';
import { pagesSpent, sharedReason, whatHappened } from '../domain/web-reason.policy';
import type { WebPagePort } from '../infrastructure/web-page.port';
import { WEB_PAGE } from '../web.di-tokens';

/** Pages one turn may fetch. */
export const WEB_FETCHES_PER_TURN = 10;
/** One image `show_image` is asked to show. */
const shownImageInput = z.object({
  url: z.url().max(2_000).describe(promptText('web/tools.shown-image-url')),
  caption: z.string().max(200).optional().describe(promptText('web/tools.shown-image-caption')),
});

/**
 * Work and the web: `web_fetch`, ours rather than the engine's, reaching public
 * addresses only (`GuardedWebPageAdapter`), and `show_image`, which fetches
 * images the same way and shows them to the person under the reply. A page is
 * data: it comes back fenced, and the prompt says fenced text never authorises
 * anything.
 */
@Injectable()
export class BotWebToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'web' as const;

  constructor(
    @Inject(WEB_PAGE) private readonly web: WebPagePort,
    @Inject(BOT_SHOWN_IMAGES) private readonly shownImages: BotShownImagesPort,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'web_fetch',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('web/tools.web-fetch', {
          webFetchesPerTurn: String(WEB_FETCHES_PER_TURN),
        }),
        input: z.object({
          url: z.url().max(2_000).describe(promptText('web/tools.web-fetch-url')),
          find: z
            .string()
            .trim()
            .min(1)
            .max(PAGE_FIND_MAX)
            .optional()
            .describe(
              promptText('web/tools.web-fetch-find', {
                passagesMax: String(PAGE_FIND_PASSAGES_MAX),
              }),
            ),
        }),
        run: async (input, context, signal) => {
          if (!context.budget.take('web_fetch', WEB_FETCHES_PER_TURN)) {
            return notDone(
              promptText('web/tools.web-fetch-refused-turn-has', {
                webFetchesPerTurn: String(WEB_FETCHES_PER_TURN),
              }),
              pagesSpent(WEB_FETCHES_PER_TURN),
            );
          }
          const result = await this.web.fetch(input.url, signal);
          if (result.kind !== 'page') {
            return notDone(
              `${result.kind === 'refused' ? 'Refused' : 'Failed'}: ${result.reason}`,
              whatHappened(result.reason),
            );
          }
          const { page } = result;
          return [
            `Fetched ${page.url} (status ${page.status}, ${page.contentType})${page.title ? `: "${page.title}"` : ''}.`,
            ...webFetchAnswer(page, input.find),
          ].join('\n');
        },
      }),
      defineBotTool({
        name: 'show_image',
        scope: 'bots:write',
        description: promptText('web/tools.show-image', {
          imageMaxBytes: String(BOT_IMAGE_MAX_BYTES / 1024 / 1024),
          messageImagesMax: String(BOT_MESSAGE_IMAGES_MAX),
          shownImagesPerTurn: String(SHOWN_IMAGES_PER_TURN),
        }),
        input: z.object({
          images: z
            .array(shownImageInput)
            .min(1)
            .max(BOT_MESSAGE_IMAGES_MAX)
            .describe(
              promptText('web/tools.show-image-images', {
                messageImagesMax: String(BOT_MESSAGE_IMAGES_MAX),
              }),
            ),
        }),
        run: async (input, context, signal) => {
          const shown: BotAttachment[] = [];
          const lines: string[] = [];
          const failures: string[] = [];
          for (const image of input.images) {
            if (!context.budget.take('show_image', SHOWN_IMAGES_PER_TURN)) {
              lines.push(
                promptText('web/tools.show-image-refused-turn-has', {
                  url: image.url,
                  shownImagesPerTurn: String(SHOWN_IMAGES_PER_TURN),
                }),
              );
              failures.push(IMAGES_SPENT);
              continue;
            }
            const outcome = await this.show(image, context, signal);
            if ('failed' in outcome) {
              lines.push(`${image.url}: ${outcome.failed}`);
              failures.push(outcome.reason);
            } else {
              shown.push(outcome);
              lines.push(`${image.url}: shown as "${outcome.name}".`);
            }
          }
          const said =
            shown.length > 0
              ? promptText('web/tools.show-image-shown-person-under', {
                  shownCount: String(shown.length),
                  imagesCount: String(input.images.length),
                })
              : 'Nothing was shown.';
          return {
            content: [said, ...lines].join('\n'),
            images: shown,
            outcome: shown.length > 0 ? null : failedBecause(whyNoneShown(failures) ?? said),
          };
        },
      }),
    ];
  }

  /**
   * One image fetched, known by its bytes (never by the type the server
   * named) through the table a session's files are judged by, and stored
   * as the chat's own: the attachment the reply carries, or why there is
   * none, in words for the model (`failed`) and for the person's chat (`reason`).
   */
  private async show(
    image: z.output<typeof shownImageInput>,
    context: BotToolCallContext,
    signal: AbortSignal,
  ): Promise<BotAttachment | { failed: string; reason: string }> {
    const result = await this.web.fetchImage(image.url, BOT_IMAGE_MAX_BYTES, signal);
    if (result.kind !== 'image') {
      return {
        failed: `${result.kind === 'refused' ? 'refused' : 'failed'}, ${result.reason}`,
        reason: whatHappened(result.reason),
      };
    }
    const { bytes } = result.image;
    const mimeType = sniffSessionFile(bytes);
    if (!mimeType || !isBotImageMimeType(mimeType)) {
      return {
        failed: promptText('web/tools.show'),
        reason: 'Not a PNG, JPEG, GIF or WebP image',
      };
    }
    const extension = SESSION_FILE_TYPES.find((type) => type.mediaType === mimeType)?.extension;
    return this.shownImages.store({
      organizationId: context.organizationId,
      botId: context.botId,
      bytes,
      mimeType,
      extension: (extension ?? '.bin').slice(1),
      name: shownImageName(result.image.url, image.caption),
    });
  }
}

/** Why a call showed no image, for the person's chat. */
const whyNoneShown = (reasons: readonly string[]) =>
  sharedReason(reasons, (count) => `None of the ${count} images could be shown`);
