import { createHash } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd/domain';
import {
  type OrganizationId,
  type SessionId,
  sessionIdSchema,
  type UserId,
} from '@oppenheimer/shared';

/** What a request asks a vendor for, in the words it was sent in. */
export interface CloudLaunchAsk {
  provider: string;
  prompt: string;
  model?: string;
  checkout: { installationId: string; githubRepoId: number; baseBranch?: string };
}

/**
 * The id a cloud session is created under. The vendor gets it as its agent's
 * id before anything is stored here, so a launch whose answer was lost can
 * only be recognised when it comes again if it comes under the same id. With
 * an `Idempotency-Key` the id is a digest of the key, the person and the
 * workspace; without one it is new.
 *
 * `ask` is part of it when a person or a program sends the request: edited and
 * sent again under the same key it is another launch, never answered with the
 * agent doing the first one. It is null for a run the queue repeats by itself:
 * nobody asked again, so whatever changed since, the run has one agent.
 */
export function cloudSessionIdOf(
  owner: { organizationId: OrganizationId; userId: UserId },
  idempotencyKey: string | null,
  ask: CloudLaunchAsk | null,
): SessionId {
  if (!idempotencyKey) return newId();
  const parts = [
    'cloud-session',
    owner.organizationId,
    owner.userId,
    idempotencyKey,
    ask && [
      ask.provider,
      ask.prompt,
      ask.model ?? null,
      ask.checkout.installationId,
      ask.checkout.githubRepoId,
      ask.checkout.baseBranch ?? null,
    ],
  ];
  const digest = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  // Laid out as a version 8 UUID, the version RFC 9562 leaves to the application.
  const variant = ((Number.parseInt(digest[16], 16) & 0x3) | 0x8).toString(16);
  return sessionIdSchema.parse(
    [
      digest.slice(0, 8),
      digest.slice(8, 12),
      `8${digest.slice(13, 16)}`,
      `${variant}${digest.slice(17, 20)}`,
      digest.slice(20, 32),
    ].join('-'),
  );
}
