import { Inject, Injectable } from '@nestjs/common';
import {
  BOT_IMAGE_MAX_BYTES,
  BOT_MESSAGE_IMAGES_MAX,
  type BotAttachment,
} from '@oppenheimer/shared';
import { SESSION_FILE_TYPES, sniffSessionFile } from '@oppenheimer/shared/protocol';
import { z } from 'zod/v4';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY, WEB_PAGE } from '../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../database/bot-attachment.repository.port';
import { BotAttachmentEntity, isBotImageMimeType } from '../domain/bot-attachment.entity';
import { promptText } from '../domain/bot-prompt-text.policy';
import { SHOWN_IMAGES_PER_TURN, shownImageName } from '../domain/bot-shown-image.policy';
import { fenceUntrusted, startOf } from '../domain/bot-tool-text.policy';
import { findInPage, PAGE_FIND_MAX, PAGE_FIND_PASSAGES_MAX } from '../domain/web-page-find.policy';
import type { BotAttachmentFilesPort } from '../infrastructure/bot-attachment-files.port';
import type { WebPage, WebPagePort } from '../infrastructure/web-page.port';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  defineBotTool,
} from './bot-tool.factory';

/** Pages one turn may fetch. */
export const WEB_FETCHES_PER_TURN = 10;
/** The most of a page's text the model is handed. */
const PAGE_TEXT_MAX = 20_000;
/** What a find that matched nothing shows of the page's start, so the bot can tell it is the page it meant. */
const NO_MATCH_START_MAX = 1_500;
/** Less text than this from an HTML page reads as a page its scripts build, not one with nothing in it. */
const THIN_PAGE_TEXT = 500;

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
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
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
            return promptText('web/tools.web-fetch-refused-turn-has', {
              webFetchesPerTurn: String(WEB_FETCHES_PER_TURN),
            });
          }
          const result = await this.web.fetch(input.url, signal);
          if (result.kind !== 'page') {
            return `${result.kind === 'refused' ? 'Refused' : 'Failed'}: ${result.reason}`;
          }
          const { page } = result;
          const fetched = `Fetched ${page.url} (status ${page.status}, ${page.contentType})${page.title ? `: "${page.title}"` : ''}.`;
          if (input.find) return [fetched, ...found(page, input.find)].join('\n');
          const cut = page.text.length > PAGE_TEXT_MAX || page.truncated;
          const text = startOf(page.text, PAGE_TEXT_MAX);
          return [
            fetched,
            promptText('web/tools.web-fetch-page-below-data'),
            fenceUntrusted('web_page', text),
            cut ? promptText('web/tools.web-fetch-page-longer-only') : '',
          ]
            .filter(Boolean)
            .join('\n');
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
          images: z.array(shownImageInput).min(1).max(BOT_MESSAGE_IMAGES_MAX),
        }),
        run: async (input, context, signal) => {
          const shown: BotAttachment[] = [];
          const lines: string[] = [];
          for (const image of input.images) {
            if (!context.budget.take('show_image', SHOWN_IMAGES_PER_TURN)) {
              lines.push(
                promptText('web/tools.show-image-refused-turn-has', {
                  url: image.url,
                  shownImagesPerTurn: String(SHOWN_IMAGES_PER_TURN),
                }),
              );
              continue;
            }
            const outcome = await this.show(image, context, signal);
            if (typeof outcome === 'string') lines.push(`${image.url}: ${outcome}`);
            else {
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
          return { content: [said, ...lines].join('\n'), images: shown };
        },
      }),
    ];
  }

  /**
   * One image fetched, known by its bytes (never by the type the server
   * named) through the table a session's files are judged by, and stored
   * as the chat's own: the attachment the reply carries, or why there is none.
   */
  private async show(
    image: z.output<typeof shownImageInput>,
    context: BotToolCallContext,
    signal: AbortSignal,
  ): Promise<BotAttachment | string> {
    const result = await this.web.fetchImage(image.url, BOT_IMAGE_MAX_BYTES, signal);
    if (result.kind !== 'image') {
      return `${result.kind === 'refused' ? 'refused' : 'failed'}, ${result.reason}`;
    }
    const { bytes } = result.image;
    const mimeType = sniffSessionFile(bytes);
    if (!mimeType || !isBotImageMimeType(mimeType)) {
      return promptText('web/tools.show');
    }
    const extension = SESSION_FILE_TYPES.find((type) => type.mediaType === mimeType)?.extension;
    const attachment = BotAttachmentEntity.upload(
      {
        organizationId: context.organizationId,
        botId: context.botId,
        uploadedByUserId: null,
        mimeType,
        sizeBytes: bytes.length,
        name: shownImageName(result.image.url, image.caption),
      },
      (extension ?? '.bin').slice(1),
    );
    await this.files.store(attachment.storageKey, bytes, mimeType);
    try {
      await this.attachments.insert(attachment);
    } catch (error) {
      await this.files.remove(attachment.storageKey).catch(() => undefined);
      throw error;
    }
    return attachment.toMessageAttachment();
  }
}

/**
 * What `web_fetch` with `find` answers: the passages of the whole page's
 * text around it, fenced as data, or which kind of no-match it is, since
 * "not on the page" is only true of a page read whole whose text came out.
 */
function found(page: WebPage, find: string): string[] {
  const { matches, passages } = findInPage(page.text, page.headings, find);
  const length = page.text.length.toLocaleString('en-US');
  const quoted = JSON.stringify(find);
  if (passages.length === 0) {
    if (/html/i.test(page.contentType) && page.text.length < THIN_PAGE_TEXT) {
      return [
        promptText('web/tools.web-fetch-no-match-thin', { length }),
        promptText('web/tools.web-fetch-page-below-data'),
        fenceUntrusted('web_page', page.text),
      ];
    }
    if (page.truncated) {
      return [promptText('web/tools.web-fetch-no-match-cut', { find: quoted, length })];
    }
    return [
      promptText('web/tools.web-fetch-no-match', { find: quoted, length }),
      promptText('web/tools.web-fetch-page-below-data'),
      fenceUntrusted('web_page', startOf(page.text, NO_MATCH_START_MAX)),
    ];
  }
  const body = passages
    .map((passage, index) => {
      const where = `[${index + 1}] at character ${passage.at.toLocaleString('en-US')}${passage.heading ? `, under the heading "${passage.heading}"` : ''}:`;
      return `${where}\n${passage.text}`;
    })
    .join('\n\n');
  return [
    promptText('web/tools.web-fetch-found', {
      find: quoted,
      matches: String(matches),
      suffix: matches === 1 ? '' : 's',
      length,
      readHow: promptText(
        page.truncated ? 'web/tools.web-fetch-read-start' : 'web/tools.web-fetch-read-whole',
      ),
      shown: String(passages.length),
      shownSuffix: passages.length === 1 ? '' : 's',
    }),
    promptText('web/tools.web-fetch-page-below-data'),
    fenceUntrusted('web_page', body),
  ];
}
