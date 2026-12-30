import { useModelProviders } from '@oppenheimer/frontend-consumer/react';
import { BOT_MESSAGE_MAX, type BotProvider } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { type HeldImage, heldImagesBlock } from '../bot-composer-image/lib/bot-images';
import type { ComposerModel } from '../lib/composer-model';

/**
 * Why the composer cannot send, the first that holds: the provider has no key
 * in the workspace (`noKey`, which the box's top edge says too), the message
 * is longer than the bot takes, an image is still uploading, failed or is one
 * the model cannot read, or a built-in command is not finished (`notice`).
 */
export function useSendBlocked({
  provider,
  model,
  content,
  images,
  notice,
}: {
  provider: BotProvider;
  model: ComposerModel;
  content: string;
  images: readonly HeldImage[];
  notice: string | undefined;
}): { noKey: string | undefined; reason: string | undefined } {
  const { t } = useTranslation();
  const { data: keyed } = useModelProviders({
    select: (rows) => rows.find((row) => row.provider === provider)?.configured,
  });
  const noKey =
    keyed === false ? t('bots.chat.noKey', { provider: model.providerLabel }) : undefined;

  function messageProblem(): string | undefined {
    const length = content.trim().length;
    if (length > BOT_MESSAGE_MAX) return t('bots.chat.tooLong', { length, max: BOT_MESSAGE_MAX });
    const block = heldImagesBlock(images, model.takesImages);
    if (block) return t(`bots.chat.images.${block}`, { model: model.label });
    return notice;
  }

  return { noKey, reason: noKey ?? messageProblem() };
}
