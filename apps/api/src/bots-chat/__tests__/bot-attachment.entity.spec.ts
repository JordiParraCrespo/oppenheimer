import { randomUUID } from 'node:crypto';
import { Duration } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import {
  BOT_IMAGE_MAX_BYTES,
  type BotId,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import {
  attachmentName,
  BOT_ATTACHMENT_SEND_WINDOW_MS,
  BOT_ATTACHMENT_UNSENT_TTL_MS,
  BotAttachmentEntity,
  isImageTooLarge,
} from '../domain/messages/bot-attachment.entity';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

/**
 * A chat image and the message that carries it: who may send an upload, what
 * a message keeps of it, and which messages may carry images at all.
 */
const organizationId = newId<OrganizationId>();
const botId = newId<BotId>();
const userId = newId<UserId>();

function upload(props: Partial<Parameters<typeof BotAttachmentEntity.upload>[0]> = {}) {
  return BotAttachmentEntity.upload(
    {
      organizationId,
      botId,
      uploadedByUserId: userId,
      mimeType: 'image/webp',
      sizeBytes: 42,
      name: 'diagram.webp',
      ...props,
    },
    'webp',
  );
}

function message(props: Partial<Parameters<typeof BotMessageEntity.createNew>[0]>) {
  return BotMessageEntity.createNew({
    organizationId,
    botId,
    turnId: randomUUID(),
    role: 'user',
    content: '',
    steps: [],
    position: 0,
    ...props,
  });
}

describe('BotAttachmentEntity', () => {
  it('closes the send window an hour before the sweep may delete an image', () => {
    expect(BOT_ATTACHMENT_UNSENT_TTL_MS - BOT_ATTACHMENT_SEND_WINDOW_MS).toBe(
      Duration.hours(1).toMilliseconds(),
    );
  });

  it('refuses a type a bot does not read and an image past the limit', () => {
    expect(() => upload({ mimeType: 'image/svg+xml' as never })).toThrow(INVALID);
    expect(() => upload({ sizeBytes: 5 * 1024 * 1024 + 1 })).toThrow(INVALID);
    expect(() => upload({ sizeBytes: 0 })).toThrow(INVALID);
  });

  it('keeps a name’s last path segment, without control characters', () => {
    expect(attachmentName('/home/ada/shots/screen\u0007.png')).toBe('screen.png');
    expect(attachmentName('C:\\Users\\ada\\a.jpg')).toBe('a.jpg');
    expect(attachmentName('x'.repeat(400))).toHaveLength(255);
    // What breaks this: a cut inside an emoji leaves a lone surrogate, which jsonb refuses.
    expect(attachmentName(`${'😀'.repeat(128)}.png`)).toBe(`${'😀'.repeat(128)}.png`);
    const cut = attachmentName('😀'.repeat(300));
    expect(Array.from(cut)).toHaveLength(255);
    expect(cut.endsWith('😀')).toBe(true);
  });
});

describe('BotMessageEntity with images', () => {
  it('lets a message of yours be images alone, with no words', () => {
    const image = upload().toMessageAttachment();
    expect(message({ attachments: [image] }).attachments).toEqual([image]);
  });

  it('still refuses a message of yours with neither words nor images', () => {
    expect(() => message({})).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringContaining('A message says something'),
      }),
    );
  });

  it('takes images the bot showed on its own message, never on an activity line, and no more than four', () => {
    const image = upload().toMessageAttachment();
    expect(message({ role: 'assistant', content: '', attachments: [image] }).attachments).toEqual([
      image,
    ]);
    expect(() =>
      message({ role: 'activity', content: '', steps: [], attachments: [image] }),
    ).toThrow(INVALID);
    expect(() => message({ attachments: [1, 2, 3, 4, 5].map(() => image) })).toThrow(INVALID);
  });
});

describe('isImageTooLarge', () => {
  it('takes an image of the limit and refuses one byte more', () => {
    expect(isImageTooLarge(BOT_IMAGE_MAX_BYTES)).toBe(false);
    expect(isImageTooLarge(BOT_IMAGE_MAX_BYTES + 1)).toBe(true);
  });
});
