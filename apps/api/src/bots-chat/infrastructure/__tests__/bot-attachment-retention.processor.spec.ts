import { commandBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../../__tests__/store-fakes.spec-support';
import { PurgeBotAttachmentsCommand } from '../../commands/purge-bot-attachments/purge-bot-attachments.command';
import { BotAttachmentRetentionProcessor } from '../bot-attachment-retention.processor';

/** When the sweep of unsent chat images runs, and that its job is the purge; what goes is the purge's spec. */
function setup() {
  const commandBus = commandBusFake(vi.fn(async () => 2));
  const queue = queueFake({ upsertJobScheduler: vi.fn(async () => undefined) });
  return { subject: new BotAttachmentRetentionProcessor(commandBus, queue), commandBus, queue };
}

describe('BotAttachmentRetentionProcessor', () => {
  it('purges the images no message carries, and says how many went', async () => {
    const { subject, commandBus } = setup();
    await expect(subject.process()).resolves.toEqual({ attachments: 2 });
    expect(commandBus.execute).toHaveBeenCalledExactlyOnceWith(
      expect.any(PurgeBotAttachmentsCommand),
    );
  });

  it('schedules itself once, by id, so every replica upserts the same entry', async () => {
    const { subject, queue } = setup();
    await subject.onApplicationBootstrap();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'bot-attachment-retention-daily',
      { pattern: '29 5 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
  });
});
