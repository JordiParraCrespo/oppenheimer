import { createHash, randomUUID } from 'node:crypto';

/**
 * The id a cloud session is created under. The vendor gets it as its agent's
 * id before anything is stored here, so a launch whose answer was lost can
 * only be recognised when it comes again if it comes under the same id: with
 * an `Idempotency-Key` the id is a digest of the key, the person, the
 * workspace and what is asked for, and without one it is new. A request edited
 * before it is sent again under the same key is another launch, never answered
 * with the agent that is doing the first one.
 */
export function cloudSessionIdOf(
  owner: { organizationId: string; userId: string },
  idempotencyKey: string | null,
  asked: {
    provider: string;
    prompt: string;
    model: string | null;
    repositoryUrl: string;
    startingRef: string;
  },
): string {
  if (!idempotencyKey) return randomUUID();
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'cloud-session',
        owner.organizationId,
        owner.userId,
        idempotencyKey,
        asked.provider,
        asked.prompt,
        asked.model,
        asked.repositoryUrl,
        asked.startingRef,
      ]),
    )
    .digest('hex');
  // Laid out as a version 8 UUID, the version RFC 9562 leaves to the application.
  const variant = ((Number.parseInt(digest[16], 16) & 0x3) | 0x8).toString(16);
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    `8${digest.slice(13, 16)}`,
    `${variant}${digest.slice(17, 20)}`,
    digest.slice(20, 32),
  ].join('-');
}
