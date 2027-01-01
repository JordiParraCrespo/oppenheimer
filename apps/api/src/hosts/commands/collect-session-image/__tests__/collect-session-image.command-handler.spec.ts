import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { parkedFileFake } from '../../../../links/__tests__/links-ports.spec-support';
import type { ParkedFile } from '../../../../links/application/parked-file.port';
import { CollectSessionImageCommand } from '../collect-session-image.command';
import { CollectSessionImageCommandHandler } from '../collect-session-image.command-handler';

describe('CollectSessionImageCommandHandler', () => {
  it('asks for the image as the host the assertion named', async () => {
    const image: ParkedFile = {
      hostId: testId('host-a'),
      sessionId: testId('s'),
      mediaType: 'image/png',
      data: Buffer.from([1]),
    };
    const images = parkedFileFake({ collect: async () => image });

    await expect(
      new CollectSessionImageCommandHandler(images).execute(
        new CollectSessionImageCommand({ hostId: testId('host-a'), commandId: 'cmd-1' }),
      ),
    ).resolves.toBe(image);
    expect(images.collect).toHaveBeenCalledWith('cmd-1', 'host-a');
  });

  it('answers HOSTS_007 when nothing is waiting, whatever the reason', async () => {
    const images = parkedFileFake({ collect: async () => undefined });

    await expect(
      new CollectSessionImageCommandHandler(images).execute(
        new CollectSessionImageCommand({ hostId: testId('host-a'), commandId: 'cmd-1' }),
      ),
    ).rejects.toMatchObject({ code: 'HOSTS_007' });
  });
});
