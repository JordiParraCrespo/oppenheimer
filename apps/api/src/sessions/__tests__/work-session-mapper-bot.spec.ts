import type { BotId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { WorkSessionResponseMapper } from '../dtos/work-session-response.mapper';

/**
 * Plan's task dialog says which bot works a task by reading `botId` off the
 * sessions linked to it. Left out of the response, every task would read as
 * nobody's and the dialog would never offer the bot's chat.
 */
describe('a session’s response', () => {
  const request = (bot: BotId | null) =>
    WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
      ...(bot ? { origin: 'bot' as const, botId: bot } : {}),
    });

  it('names the bot that started it', () => {
    expect(
      new WorkSessionResponseMapper().toResponse(request(testId('bot-bohr')), {
        unattendedAfterMinutes: 10,
        muted: false,
        now: new Date(),
      }).botId,
    ).toBe('bot-bohr');
  });

  it('names no bot for a person’s session', () => {
    expect(
      new WorkSessionResponseMapper().toResponse(request(null), {
        unattendedAfterMinutes: 10,
        muted: false,
        now: new Date(),
      }).botId,
    ).toBeNull();
  });
});
