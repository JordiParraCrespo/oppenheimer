import { emptyScope } from '@oppenheimer/backend-authz';
import type { SessionSharedFile } from '@oppenheimer/shared';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import {
  FindSessionSharedPreviewQuery,
  type SessionSharedPreviewRead,
} from '../../../../../sessions/queries/find-session-shared-preview/find-session-shared-preview.query';
import {
  botAttachmentFilesFake,
  botAttachmentRepositoryFake,
} from '../../../../__tests__/bot-chat-ports.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import { BotAttachmentStorePolicy } from '../../../../application/messages/bot-attachment-store.policy';
import { BotShownImagesResolver } from '../../../../application/messages/bot-shown-images.resolver';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import type { BotAttachmentRepositoryPort } from '../../../../database/bot-attachment.repository.port';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  SHOWN_IMAGES_DATA_KEY,
  SHOWN_IMAGES_PER_TURN,
} from '../../../../domain/messages/bot-shown-image.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import type { BotAttachmentFilesPort } from '../../../../infrastructure/bot-attachment-files.port';
import { BotSessionFileToolsFactory } from '../sessions/bot-session-file-tools.factory';

/**
 * `show_session_file` as the model sees it: an image an agent shared is shown
 * under the bot's reply as the bot's own JPEG attachment, from the preview the
 * sessions module read off the host; anything else (a text file, an id the
 * session never listed, a host that is away) is refused in words that say
 * what to do instead, and stores nothing. The host round trip is the relay
 * adapter's spec; which files are asked of the host is the query handler's.
 */
const SESSION = '3f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64');
const signal = new AbortController().signal;

const context = (): BotToolContext => ({
  owner: emptyScope('owner-1', 'org-1'),
  organizationId: 'org-1',
  botId: 'bot-1',
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'UTC',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
  approvals: { request: vi.fn() },
});

const file = (overrides: Partial<SessionSharedFile> = {}): SessionSharedFile => ({
  id: '3f9a7c1e2b4d6a80',
  name: 'home-dark.png',
  mediaType: 'image/png',
  size: 812_000,
  caption: 'The home page, dark',
  hasPreview: true,
  at: '2026-11-03T10:00:00.000Z',
  ...overrides,
});

function setup(read: SessionSharedPreviewRead) {
  const queryBus = { execute: vi.fn(async (_query: unknown) => read) };
  const attachments = { insert: vi.fn<BotAttachmentRepositoryPort['insert']>(async () => {}) };
  const files = {
    store: vi.fn<BotAttachmentFilesPort['store']>(async () => {}),
    remove: vi.fn<BotAttachmentFilesPort['remove']>(async () => {}),
  };
  const [tool] = new BotSessionFileToolsFactory(
    queryBusFake(queryBus.execute),
    new BotShownImagesResolver(
      new BotAttachmentStorePolicy(
        botAttachmentRepositoryFake(attachments),
        botAttachmentFilesFake(files),
      ),
    ),
  ).definitions();
  if (!tool) throw new Error('no show_session_file');
  return { queryBus, attachments, files, tool };
}

describe('show_session_file', () => {
  // The regression: the bot cannot show the screenshot its agent took, or
  // shows it as something other than an image the chat can draw.
  it('stores the host’s preview as the bot’s own JPEG and hands it to the chat', async () => {
    const shared = file();
    const { tool, queryBus, attachments, files } = setup({
      kind: 'preview',
      file: shared,
      mediaType: 'image/jpeg',
      data: JPEG,
    });

    const result = await tool
      .bind(context())
      .run({ session_id: SESSION, file_id: shared.id }, { signal });

    const asked = queryBus.execute.mock.calls[0]?.[0];
    expect(asked).toBeInstanceOf(FindSessionSharedPreviewQuery);
    expect(asked).toMatchObject({ sessionId: SESSION, fileId: shared.id });
    expect(result.isError).toBeFalsy();
    expect(result.content).toContain('Shown to the person under your reply as "home-dark.png"');
    const stored = attachments.insert.mock.calls.map(([attachment]) => attachment);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      mimeType: 'image/jpeg',
      uploadedByUserId: null,
      name: 'home-dark.png',
      sizeBytes: 6,
    });
    expect(files.store).toHaveBeenCalledWith(
      stored[0]?.storageKey,
      Buffer.from(JPEG, 'base64'),
      'image/jpeg',
    );
    expect(JSON.parse(result.data?.[SHOWN_IMAGES_DATA_KEY] ?? '[]')).toHaveLength(1);
  });

  it('keeps the preview under a long name cut before the emoji its limit falls in', async () => {
    const { tool, attachments } = setup({
      kind: 'preview',
      file: file({ name: `${'a'.repeat(199)}📷.png` }),
      mediaType: 'image/jpeg',
      data: JPEG,
    });
    await tool.bind(context()).run({ session_id: SESSION, file_id: 'x1' }, { signal });
    expect(attachments.insert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'a'.repeat(199) }),
    );
  });

  // The regression: an attachment kept under no name, when the host sent none.
  it('keeps the preview of a file with no name as `image`', async () => {
    const { tool, attachments } = setup({
      kind: 'preview',
      file: file({ name: '' }),
      mediaType: 'image/jpeg',
      data: JPEG,
    });
    await tool.bind(context()).run({ session_id: SESSION, file_id: 'x1' }, { signal });
    expect(attachments.insert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'image' }),
    );
  });

  // The regression: a text file or an unknown id answered as if it were
  // shown, or as an error the bot cannot act on, with an orphan stored.
  it.each<[string, SessionSharedPreviewRead, string, string]>([
    [
      'a text file',
      {
        kind: 'no_preview',
        file: file({ name: 'notes.md', mediaType: 'text/markdown', hasPreview: false }),
      },
      'notes.md (text/markdown) is not an image',
      'The file is not an image that can be shown',
    ],
    [
      'a file with a preview that is no image',
      {
        kind: 'preview',
        file: file({ name: 'plan.pdf', mediaType: 'application/pdf' }),
        mediaType: 'image/jpeg',
        data: JPEG,
      },
      'plan.pdf (application/pdf) is not an image',
      'The file is not an image that can be shown',
    ],
    [
      'a host that cannot hand files over',
      { kind: 'not_supported', file: file() },
      'too old',
      'The runner on the session’s host is too old for this',
    ],
    [
      'a host that went quiet',
      { kind: 'timed_out', file: file() },
      'in time',
      'The session’s host did not answer in time',
    ],
    [
      'an id the session never listed',
      { kind: 'unknown_file' },
      'get_session lists the files',
      'The session lists no such file',
    ],
    [
      'a host that is away',
      { kind: 'host_offline', file: file() },
      'host is offline',
      'The session’s host is offline',
    ],
    [
      'a file the host cleaned up',
      { kind: 'gone', file: file(), code: 'SESS_016' },
      'SESS_016',
      'The host could not give the file',
    ],
  ])('refuses %s in words and stores nothing', async (_name, read, said, reason) => {
    const { tool, attachments, files } = setup(read);
    const result = await tool
      .bind(context())
      .run({ session_id: SESSION, file_id: 'x1' }, { signal });
    expect(result.content).toContain(said);
    // The bot reads its own words for it, never the person's line.
    expect(result.content).not.toContain(reason);
    expect(Object.keys(result.data ?? {})).toEqual([STEP_OUTCOME_DATA_KEY]);
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
      kind: 'failed',
      reason,
    });
    expect(attachments.insert).not.toHaveBeenCalled();
    expect(files.store).not.toHaveBeenCalled();
  });

  it(`shares the turn's ${SHOWN_IMAGES_PER_TURN} images with show_image`, async () => {
    const { tool, attachments } = setup({
      kind: 'preview',
      file: file(),
      mediaType: 'image/jpeg',
      data: JPEG,
    });
    const turn = context();
    for (let shown = 0; shown < SHOWN_IMAGES_PER_TURN; shown += 1) {
      turn.budget.take('show_image', SHOWN_IMAGES_PER_TURN);
    }
    const result = await tool.bind(turn).run({ session_id: SESSION, file_id: 'x1' }, { signal });
    expect(result.content).toContain('the limit');
    expect(codedReason(result.data)).toBe(
      `Over the ${SHOWN_IMAGES_PER_TURN} images one turn may show`,
    );
    expect(attachments.insert).not.toHaveBeenCalled();
  });
});
