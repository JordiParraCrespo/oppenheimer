import type { UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { storedAuthorOf } from '../domain/bot.types';
import { BotSkillEntity } from '../domain/skills/bot-skill.entity';
import { NOW } from './bot-clock.spec-support';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

/**
 * A skill's invariants: a name that can be typed as a command, the
 * description and body within their bounds, someone who may run it, and its
 * source following whoever last changed its words. The table and its
 * constraints are the integration spec's.
 */
const owner = { kind: 'user', userId: testId<UserId>('owner-1') } as const;

function skill(overrides: Partial<Parameters<typeof BotSkillEntity.createNew>[0]> = {}) {
  return BotSkillEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    name: 'release-notes',
    description: ' Writes the release notes. ',
    body: ' 1. Read the merged pull requests. ',
    actor: owner,
    ...overrides,
  });
}

describe('BotSkillEntity', () => {
  it('starts runnable by the person and the bot, trimmed, written by whoever made it', () => {
    expect(skill()).toMatchObject({
      name: 'release-notes',
      description: 'Writes the release notes.',
      body: '1. Read the merged pull requests.',
      userInvocable: true,
      modelInvocable: true,
      source: 'user',
    });
    expect(skill({ actor: { kind: 'bot' } }).source).toBe('bot');
  });

  it('refuses a name that cannot be typed after a slash, or the generic /skill', () => {
    for (const name of ['Release', 'release notes', '-x', 'skill', 'a'.repeat(33)]) {
      expect(() => skill({ name })).toThrow(INVALID);
    }
  });

  it('refuses a name Oppenheimer holds, given new or by a rename, but still loads a row saved under one before it was reserved', () => {
    for (const name of ['goal', 'oppenheimer', 'recap']) {
      expect(() => skill({ name })).toThrow(
        expect.objectContaining({
          code: 'GENERIC.ARGUMENT_INVALID',
          message: expect.stringMatching(/Oppenheimer uses that name/),
        }),
      );
    }
    const renamed = skill();
    expect(() => renamed.edit({ name: 'oppenheimer' }, owner, NOW)).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringMatching(/Oppenheimer uses that name/),
      }),
    );
    const saved = skill();
    const loaded = BotSkillEntity.create({
      id: saved.id,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
      props: { ...saved.getProps(), name: 'oppenheimer' },
    });
    expect(loaded.name).toBe('oppenheimer');
    loaded.edit({ body: 'Still mine.' }, owner, NOW);
    expect(loaded).toMatchObject({ name: 'oppenheimer', body: 'Still mine.' });
  });

  it('refuses a skill nobody may run', () => {
    expect(() => skill({ userInvocable: false, modelInvocable: false })).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringMatching(/turn one of them on/),
      }),
    );
    const runnable = skill({ userInvocable: false });
    expect(() => runnable.edit({ modelInvocable: false }, owner, NOW)).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringMatching(/turn one of them on/),
      }),
    );
  });

  it('makes whoever rewords it its source, and not whoever only changes who runs it', () => {
    const saved = skill({ actor: { kind: 'bot' } });
    saved.edit({ userInvocable: false }, owner, NOW);
    expect(saved.source).toBe('bot');
    saved.edit({ body: 'New steps.' }, owner, NOW);
    expect(saved).toMatchObject({ body: 'New steps.', source: 'user', updatedAt: NOW });
  });

  it('archives and restores, never a pinned skill, and pinning brings an archived one back', () => {
    const now = new Date('2026-12-19T10:00:00Z');
    const kept = skill();
    kept.archive(true, now);
    expect(kept.archivedAt).toEqual(now);
    kept.pin(true, NOW);
    // Pinning an archived one is a use of it, now.
    expect(kept).toMatchObject({ pinned: true, archivedAt: null, lastUsedAt: NOW, updatedAt: NOW });
    expect(() => kept.archive(true, now)).toThrow(INVALID);
    kept.pin(false, NOW);
    kept.archive(true, now);
    kept.archive(false, now);
    expect(kept.archived).toBe(false);
  });

  it('pins and archives without changing who wrote it', () => {
    const own = skill({ actor: { kind: 'bot' } });
    own.edit({ pinned: true }, owner, NOW);
    own.edit({ pinned: false, archived: true }, owner, NOW);
    expect(own).toMatchObject({ source: 'bot', pinned: false });
    expect(own.archived).toBe(true);
  });

  it('counts bringing a skill back as a use, so tidying does not put it away again', () => {
    const now = new Date('2026-12-19T10:00:00Z');
    const restored = skill();
    restored.archive(true, new Date('2026-11-01T10:00:00Z'));
    restored.archive(false, now);
    expect(restored.lastUsedAt).toEqual(now);
    restored.edit({ usedAt: new Date('2026-12-01T10:00:00Z') }, owner, NOW);
    expect(restored.lastUsedAt).toEqual(now);
  });

  it.each([
    [{ name: 'notes' }, true],
    [{ description: 'Writes them.' }, true],
    [{ body: '1. Write.' }, true],
    [{ body: '1. Read the merged pull requests. ' }, false],
    [{ pinned: true, modelInvocable: false }, false],
  ])('makes a revision of %j: %s', (change, reworded) => {
    const saved = skill();
    expect(saved.reworded).toBe(false);
    saved.edit(change, owner, NOW);
    expect(saved.reworded).toBe(reworded);
  });

  it('starts a copy on another bot at its first revision, not yet used', () => {
    const saved = skill();
    const worn = BotSkillEntity.create({
      id: saved.id,
      props: { ...saved.getProps(), revision: 7, lastUsedAt: new Date() },
    });
    expect(worn.copyFor(testId('other'))).toMatchObject({
      botId: 'other',
      revision: 1,
      lastUsedAt: null,
    });
  });
});

describe('storedAuthorOf', () => {
  // What breaks this: the curator merging away a skill it cannot say the bot wrote.
  it('reads who wrote a stored skill, and an author this build does not know as a person', () => {
    expect(storedAuthorOf('bot')).toBe('bot');
    expect(storedAuthorOf('curator')).toBe('user');
  });
});
