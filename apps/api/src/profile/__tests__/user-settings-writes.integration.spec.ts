import { systemClock } from '@oppenheimer/backend-core';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { SetAttentionIdleCommand } from '../commands/set-attention-idle/set-attention-idle.command';
import { SetAttentionIdleCommandHandler } from '../commands/set-attention-idle/set-attention-idle.command-handler';
import { SetClaudeRemoteControlCommand } from '../commands/set-claude-remote-control/set-claude-remote-control.command';
import { SetClaudeRemoteControlCommandHandler } from '../commands/set-claude-remote-control/set-claude-remote-control.command-handler';
import { UpdateUserSettingsCommand } from '../commands/update-user-settings/update-user-settings.command';
import { UpdateUserSettingsCommandHandler } from '../commands/update-user-settings/update-user-settings.command-handler';
import { ProfileMapper } from '../database/profile.mapper';
import { UserSettingsOrmEntity } from '../database/user-settings.orm-entity';
import { UserSettingsRepository } from '../database/user-settings.repository';

/**
 * The three commands that write one settings row, two at a time, on the real
 * repository and Postgres: the second lands between the first one's read and
 * its write, on an account that has a row and on one that has none. Written
 * from a whole stale copy, the pane would turn "Show sessions in the Claude
 * app" back off, and a first save would put back the defaults.
 */
describe('writes to a user’s settings (integration)', () => {
  const STATEMENT = /"user_settings"/;

  let writes: InterleavedWrites;
  let userId: UserId;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([UserSettingsOrmEntity]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    userId = newId();
    await writes.rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ada Lovelace', $2, 'Ada', 'Lovelace')`,
      [userId, `${userId}@example.com`],
    );
  });

  const settingsOn = (on: DataSource) =>
    new UserSettingsRepository(
      on.getRepository(UserSettingsOrmEntity),
      new ProfileMapper(),
      new OutboxService(on),
    );

  const setRemoteControl = (on: DataSource, enabled = true) =>
    new SetClaudeRemoteControlCommandHandler(settingsOn(on), systemClock).execute(
      new SetClaudeRemoteControlCommand({ userId, enabled }),
    );

  const PANE = {
    theme: 'dark',
    locale: 'es',
    density: 'compact',
    weeklyDigest: false,
    productUpdates: true,
  } as const;

  const COMMANDS = {
    'the settings pane': {
      run: (on: DataSource) =>
        new UpdateUserSettingsCommandHandler(settingsOn(on), systemClock).execute(
          new UpdateUserSettingsCommand({ userId, ...PANE }),
        ),
      saved: PANE,
    },
    'the idle threshold': {
      run: (on: DataSource) =>
        new SetAttentionIdleCommandHandler(settingsOn(on), systemClock).execute(
          new SetAttentionIdleCommand({ userId, seconds: 120 }),
        ),
      saved: { attentionIdleSeconds: 120 },
    },
    'the Claude app switch': {
      run: (on: DataSource) => setRemoteControl(on),
      saved: { claudeRemoteControl: true },
    },
  } as const;
  type Name = keyof typeof COMMANDS;
  const NAMES = Object.keys(COMMANDS) as Name[];
  const PAIRS = NAMES.flatMap((first) =>
    NAMES.filter((second) => second !== first).map((second) => [first, second] as const),
  );

  const rows = (): Promise<Record<string, unknown>[]> =>
    writes.rival.query(`SELECT * FROM "user_settings" WHERE "userId" = $1`, [userId]);

  async function createRow(): Promise<void> {
    await writes.rival.query(`INSERT INTO "user_settings" ("userId") VALUES ($1)`, [userId]);
  }

  // What the hosts are told: a wrong answer shows a person's sessions in the
  // Claude app after they said no.
  it('reads the Claude app switch as saved, and as none before a first save', async () => {
    const settings = settingsOn(writes.subject);
    expect((await settings.findClaudeRemoteControl(userId)).isNone()).toBe(true);

    await setRemoteControl(writes.subject);
    expect((await settings.findClaudeRemoteControl(userId)).unwrap()).toBe(true);

    await setRemoteControl(writes.subject, false);
    expect((await settings.findClaudeRemoteControl(userId)).unwrap()).toBe(false);
  });

  describe.each([
    { at: 'on an account with settings', hasRow: true, skip: 0 },
    { at: 'on an account with settings, one statement later', hasRow: true, skip: 1 },
    { at: 'on an account’s first save', hasRow: false, skip: 0 },
  ])('$at', ({ hasRow, skip }) => {
    it.each(PAIRS)('%s keeps what %s saved meanwhile', async (first, second) => {
      if (hasRow) await createRow();

      await writes.during(() => COMMANDS[first].run(writes.subject), {
        after: STATEMENT,
        skip,
        write: () => COMMANDS[second].run(writes.rival),
      });

      const saved = await rows();
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ ...COMMANDS[first].saved, ...COMMANDS[second].saved });
      const switched = [first, second].includes('the Claude app switch');
      expect(await writes.eventsOf(userId)).toEqual(
        switched ? ['ClaudeRemoteControlChangedDomainEvent'] : [],
      );
    });

    it('tells the hosts once when the switch is turned on twice at once', async () => {
      if (hasRow) await createRow();

      await writes.during(() => setRemoteControl(writes.subject), {
        after: STATEMENT,
        skip,
        write: () => setRemoteControl(writes.rival),
      });

      expect(await rows()).toMatchObject([{ claudeRemoteControl: true }]);
      expect(await writes.eventsOf(userId)).toEqual(['ClaudeRemoteControlChangedDomainEvent']);
    });
  });

  it('starts from the defaults on a first save', async () => {
    await COMMANDS['the idle threshold'].run(writes.subject);

    expect(await rows()).toMatchObject([
      {
        theme: 'system',
        locale: 'en',
        density: 'comfortable',
        weeklyDigest: true,
        productUpdates: false,
        claudeRemoteControl: false,
        attentionIdleSeconds: 120,
      },
    ]);
  });

  it('leaves no row behind when a first save’s event cannot be staged', async () => {
    await writes.whileTheOutboxRefuses(async () => {
      await expect(setRemoteControl(writes.subject)).rejects.toThrow(/refuse_all/);
    });

    expect(await rows()).toEqual([]);
    expect(await writes.eventsOf(userId)).toEqual([]);
  });

  it('leaves updatedAt alone and tells no host when the switch is already there', async () => {
    await createRow();
    const before = await rows();

    await setRemoteControl(writes.subject, false);

    expect(await rows()).toEqual(before);
    expect(await writes.eventsOf(userId)).toEqual([]);
  });
});
