import { BOT_IMAGE_MAX_BYTES, type BotId, type OrganizationId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../__tests__/ids.spec-support';
import { botAttachmentRepositoryFake } from '../../__tests__/bot-chat-ports.spec-support';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';
import { BotAttachmentStorePolicy } from '../messages/bot-attachment-store.policy';
import { BotChatImageResolver } from '../messages/bot-chat-image.resolver';
import { BotPeerImagesResolver } from '../peers/bot-peer-images.resolver';

/**
 * The images one bot sends another: each is looked up in the sender's own
 * conversation (an id from another chat is refused as not found), read from
 * storage, and stored again as the receiving bot's own, by no person, so the
 * peer message can claim it. A file that is gone or no longer fits the image
 * limit refuses the whole message, copying nothing, and so does a receiving
 * bot whose provider reads no images. Which rows
 * `findInConversation` matches, and the claim on queueing, are the
 * repository's SQL, held by the integration suite.
 */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const from = {
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('ada'),
  conversationId: 'whatsapp-chat',
};
const grace = { id: testId<BotId>('grace'), name: 'Grace', provider: 'anthropic' as const };

const whatsappImage = (id: string) =>
  BotAttachmentEntity.create({
    id,
    props: {
      organizationId: testId('org-1'),
      botId: testId('ada'),
      uploadedByUserId: null,
      messageId: 'message-1',
      storageKey: `bot-attachments/org-1/ada/${id}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: PNG.length,
      name: 'screenshot.jpg',
    },
  });

function setup(known: BotAttachmentEntity[], bytes: Buffer | null = PNG) {
  const attachments = {
    findInConversation: vi.fn<BotAttachmentRepositoryPort['findInConversation']>(
      async (_org, _bot, _conversation, id) => {
        const found = known.find((image) => image.id === id);
        return found ? Some(found) : None;
      },
    ),
    insert: vi.fn<BotAttachmentRepositoryPort['insert']>(async () => undefined),
  };
  const files = {
    read: vi.fn<BotAttachmentFilesPort['read']>(async () => {
      if (!bytes) throw new Error('gone');
      return bytes;
    }),
    store: vi.fn<BotAttachmentFilesPort['store']>(async () => undefined),
    remove: vi.fn<BotAttachmentFilesPort['remove']>(async () => undefined),
  };
  const repository = botAttachmentRepositoryFake(attachments);
  const resolver = new BotPeerImagesResolver(
    new BotAttachmentStorePolicy(repository, files),
    new BotChatImageResolver(repository, files),
  );
  return { resolver, attachments, files };
}

describe('BotPeerImagesResolver', () => {
  it("copies each image of the sender's chat as the receiving bot's own, stored by no person", async () => {
    const image = whatsappImage('11111111-1111-4111-8111-111111111111');
    const { resolver, attachments, files } = setup([image]);
    const result = await resolver.copy(from, grace, [image.id, image.id]);

    expect(attachments.findInConversation).toHaveBeenCalledWith(
      'org-1',
      'ada',
      'whatsapp-chat',
      image.id,
    );
    expect(attachments.insert).toHaveBeenCalledTimes(1);
    const [copy] = attachments.insert.mock.calls[0];
    expect(copy).toMatchObject({
      botId: 'grace',
      uploadedByUserId: null,
      messageId: null,
      mimeType: 'image/jpeg',
      name: 'screenshot.jpg',
    });
    expect(copy.id).not.toBe(image.id);
    expect(copy.storageKey).toMatch(/^bot-attachments\/org-1\/grace\/.+\.jpg$/);
    expect(files.store).toHaveBeenCalledWith(copy.storageKey, PNG, 'image/jpeg');
    expect(result).toEqual({ images: [copy.toMessageAttachment()] });
  });

  it('refuses an id that is no image of this chat, and copies nothing', async () => {
    const image = whatsappImage('11111111-1111-4111-8111-111111111111');
    const { resolver, attachments, files } = setup([image]);
    const result = await resolver.copy(from, grace, [
      image.id,
      '22222222-2222-4222-8222-222222222222',
    ]);
    expect(result).toEqual({
      refusal: expect.stringContaining('no image 22222222-2222-4222-8222-222222222222'),
    });
    expect(files.store).not.toHaveBeenCalled();
    expect(attachments.insert).not.toHaveBeenCalled();
  });

  it('refuses an image whose file is gone or past the limit, and copies nothing', async () => {
    const image = whatsappImage('11111111-1111-4111-8111-111111111111');
    for (const bytes of [null, Buffer.alloc(BOT_IMAGE_MAX_BYTES + 1)]) {
      const { resolver, attachments } = setup([image], bytes);
      expect(await resolver.copy(from, grace, [image.id])).toEqual({
        refusal: expect.stringContaining('"screenshot.jpg" could not be read'),
      });
      expect(attachments.insert).not.toHaveBeenCalled();
    }
  });

  it('refuses images for a bot whose provider reads none, before reading any', async () => {
    const image = whatsappImage('11111111-1111-4111-8111-111111111111');
    const { resolver, attachments, files } = setup([image]);
    const glm = { id: testId<BotId>('zhipu'), name: 'Zhipu', provider: 'glm' as const };
    expect(await resolver.copy(from, glm, [image.id])).toEqual({
      refusal: expect.stringContaining('Zhipu runs on'),
    });
    expect(attachments.findInConversation).not.toHaveBeenCalled();
    expect(files.store).not.toHaveBeenCalled();
    expect(await resolver.copy(from, glm, [])).toEqual({ images: [] });
  });
});
