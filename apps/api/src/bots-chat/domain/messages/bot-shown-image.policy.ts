import type { BotAttachment } from '@oppenheimer/shared';
import { cut, startOf } from '../tools/bot-tool-text.policy';
import { toAttachment } from './bot-message-media.policy';
import { causeOf } from './bot-step-cause.policy';

/**
 * Images a bot shows the person (`show_image`): fetched
 * from the web by their address, stored as the chat's own images, and drawn
 * under the bot's reply the way the person's sit over theirs.
 */

/** Images one turn may show, over all its `show_image` calls. */
export const SHOWN_IMAGES_PER_TURN = 8;

/** How much of a file's name an image shown from it is kept under, in UTF-16 units. */
const SHOWN_IMAGE_NAME_MAX = 200;

/** Why an image past them was not shown, for the person's chat. */
export const IMAGES_SPENT = causeOf('imagesSpent', { max: String(SHOWN_IMAGES_PER_TURN) });

/** The key a `show_image` call's data carries the images it stored under, as JSON. */
export const SHOWN_IMAGES_DATA_KEY = 'shownImages';

/**
 * The name an image is kept under, for the chat's alt text and the viewer's
 * title: the caption the bot gave it, or the last segment of its address,
 * or `image` when the address ends in none.
 */
export function shownImageName(url: string, caption: string | undefined): string {
  if (caption?.trim()) return caption.trim();
  try {
    const segment = new URL(url).pathname.split('/').filter(Boolean).pop();
    return segment ? decodeURIComponent(segment) : 'image';
  } catch {
    return 'image';
  }
}

/**
 * The name an image shown from a mail's attachment is kept under: the start of the file's
 * own, never half a character (`jsonb` refuses half an emoji, and the turn
 * with it), or `image` when the file has none.
 */
export function mailImageName(filename: string): string {
  return startOf(filename, SHOWN_IMAGE_NAME_MAX) || 'image';
}

/** The name an image a session's agent shared is kept under: a long one says that it was cut. */
export function sharedFileImageName(filename: string): string {
  return cut(filename, SHOWN_IMAGE_NAME_MAX);
}

/**
 * The images a `show_image` call stored, narrowed once from the JSON its
 * data carried (a tool's data is strings only). Anything else reads as none,
 * and an image it cannot read is dropped.
 */
export function toShownImages(raw: string | undefined): BotAttachment[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item) =>
    item && typeof item === 'object' ? toAttachment(item as Record<string, unknown>) : [],
  );
}
