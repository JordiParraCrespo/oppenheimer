import { describe, expect, it } from 'vitest';
import { SESSION_CREATE_MAX_FILES } from '../../protocol/session-file.js';
import { FIELD_BOUNDS, MODEL_ID_MAX } from '../primitives.js';
import {
  createSessionSchema,
  issueSessionPreviewSchema,
  MAX_SESSION_CHECKOUTS,
  prepareSessionSchema,
  renameSessionSchema,
  reportCloudStatusSchema,
  SESSION_PREVIEW_PATH_MAX,
  sessionLaunchSchema,
  startCloudSessionSchema,
} from '../session.schema.js';
import { heldAt, letters, limitsHeldBy, listOf, uuidAt } from './refused-at.spec-support.js';

/** What a session starts with: a model id past the column would fail its insert, not its form. */
describe('sessionLaunchSchema', () => {
  it('takes a model id up to its bound, and never an empty one', () => {
    const takes = (model: string) => sessionLaunchSchema.safeParse({ model }).success;
    expect(takes('m'.repeat(MODEL_ID_MAX))).toBe(true);
    expect(takes('m'.repeat(MODEL_ID_MAX + 1))).toBe(false);
    expect(takes('')).toBe(false);
  });
});

describe('a session’s limits', () => {
  const checkout = (at: number) => ({ installationId: uuidAt(at), githubRepoId: at + 1 });

  it('hold a new one to its name, its repositories and its files', () => {
    expect(
      limitsHeldBy(createSessionSchema, (over) => ({
        hostId: uuidAt(1),
        agent: 'claude-code',
        name: letters(FIELD_BOUNDS.displayName.max + over),
        checkouts: listOf(MAX_SESSION_CHECKOUTS + over, checkout),
        prompt: 'Fix it',
        attachmentIds: listOf(SESSION_CREATE_MAX_FILES + over, uuidAt),
      })),
    ).toEqual(heldAt('name', 'checkouts', 'attachmentIds'));
  });

  it('hold one in a vendor’s cloud to its model and its base branch', () => {
    expect(
      limitsHeldBy(startCloudSessionSchema, (over) => ({
        provider: 'cursor',
        checkout: { ...checkout(1), baseBranch: letters(FIELD_BOUNDS.gitRef.max + over) },
        prompt: 'Fix it',
        model: letters(MODEL_ID_MAX + over),
      })),
    ).toEqual(heldAt('checkout.baseBranch', 'model'));
  });

  it('hold a Codex one to the id of its environment', () => {
    expect(
      limitsHeldBy(createSessionSchema, (over) => ({
        hostId: uuidAt(1),
        agent: 'codex',
        cloud: true,
        codexEnvironment: letters(FIELD_BOUNDS.codexEnvironment.max + over),
        checkouts: [checkout(1)],
        prompt: 'Fix it',
      })),
    ).toEqual(heldAt('codexEnvironment'));
  });

  it('hold what is asked of a running one', () => {
    expect(
      limitsHeldBy(prepareSessionSchema, (over) => ({
        hostId: uuidAt(1),
        checkouts: listOf(MAX_SESSION_CHECKOUTS + over, checkout),
      })),
    ).toEqual(heldAt('checkouts'));
    expect(
      limitsHeldBy(renameSessionSchema, (over) => ({
        name: letters(FIELD_BOUNDS.displayName.max + over),
      })),
    ).toEqual(heldAt('name'));
    expect(
      limitsHeldBy(issueSessionPreviewSchema, (over) => ({
        port: 65535 + over,
        path: letters(SESSION_PREVIEW_PATH_MAX + over),
      })),
    ).toEqual(heldAt('port', 'path'));
    expect(
      limitsHeldBy(reportCloudStatusSchema, (over) => ({
        sessions: listOf(200 + over, () => ({
          cloudSessionId: 'session_01ChatBridge00',
          state: 'running',
        })),
      })),
    ).toEqual(heldAt('sessions'));
  });
});
