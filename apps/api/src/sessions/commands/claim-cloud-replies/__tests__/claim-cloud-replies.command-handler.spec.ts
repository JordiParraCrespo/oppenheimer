import { emptyScope } from '@oppenheimer/backend-authz';
import type { OrganizationId } from '@oppenheimer/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { sessionCloudChatRepositoryFake } from '../../../__tests__/sessions-ports.spec-support';
import type { BrowserCloudReply } from '../../../database/session-cloud-chat.repository.port';
import { ClaimCloudRepliesCommand } from '../claim-cloud-replies.command';
import { ClaimCloudRepliesCommandHandler } from '../claim-cloud-replies.command-handler';

/**
 * The wait of a long poll. What breaks this: a loop that looks once, one that
 * answers before the time asked, or one the wall clock's correction stretches.
 */
describe('ClaimCloudRepliesCommandHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const REPLY = { id: 'reply-1', text: 'Also the signup page' } as BrowserCloudReply;

  function setup() {
    const chat = sessionCloudChatRepositoryFake({ claimRepliesForBrowser: async () => [] });
    const handler = new ClaimCloudRepliesCommandHandler(chat);
    const ask = (waitSeconds: number, organizationId: OrganizationId | null = testId('org-1')) =>
      handler.execute(
        new ClaimCloudRepliesCommand({
          scope: emptyScope(testId('user-1'), organizationId),
          userId: testId('user-1'),
          waitSeconds,
        }),
      );
    return { chat, ask };
  }

  it('answers a reply that came by the second look', async () => {
    const { chat, ask } = setup();
    chat.claimRepliesForBrowser.mockResolvedValueOnce([]).mockResolvedValueOnce([REPLY]);
    const answer = ask(20);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(answer).resolves.toEqual([REPLY]);
    expect(chat.claimRepliesForBrowser).toHaveBeenCalledTimes(2);
  });

  it('answers none at the deadline and not before, whatever the wall clock does', async () => {
    const { ask } = setup();
    const answered = vi.fn();
    const answer = ask(3).then(answered);
    await vi.advanceTimersByTimeAsync(1500);
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(1499);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(answered).toHaveBeenCalledWith([]);
  });

  it('refuses a caller in no workspace, and claims nothing', async () => {
    const { chat, ask } = setup();
    await expect(ask(0, null)).rejects.toMatchObject({ code: 'SESSIONS_002' });
    expect(chat.claimRepliesForBrowser).not.toHaveBeenCalled();
  });
});
