import { z } from 'zod';
import { OFFSET_INSTANT_PATTERN, UTC_INSTANT_PATTERN } from '../schemas/scalars.js';

/**
 * The string formats on the runner link, with their patterns written here.
 *
 * Each pattern travels in `protocol.schema.json` to runners already installed,
 * and changing one is a protocol break (`./compatibility.ts`), so none may move
 * because Zod reworded its own. They are functions because the emitter lifts a
 * schema object used twice into `$defs`, and these belong inline.
 */

const UUID_PATTERN =
  /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000)$/;

/** The same, or the max UUID: what the link has taken for a stream's name since it had one. */
const STREAM_ID_PATTERN = new RegExp(
  `${UUID_PATTERN.source.slice(0, -2)}|ffffffff-ffff-ffff-ffff-ffffffffffff)$`,
);

const EMAIL_LOCAL_PART = "(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-\\.]*)[A-Za-z0-9_+-]";
const EMAIL_DOMAIN = '([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}';
const EMAIL_PATTERN = new RegExp(`^${EMAIL_LOCAL_PART}@${EMAIL_DOMAIN}$`);

/** A UUID as RFC 9562 defines one, or the nil UUID. */
export const wireUuid = () => z.stringFormat('uuid', UUID_PATTERN);

/** The name a browser gives everything one terminal types. */
export const wireStreamId = () => z.stringFormat('uuid', STREAM_ID_PATTERN);

export const wireEmail = () => z.email({ pattern: EMAIL_PATTERN });

/** An instant in UTC. */
export const wireInstant = () => z.stringFormat('datetime', UTC_INSTANT_PATTERN);

/** An instant with an offset, as Go's RFC 3339 writes it. */
export const wireOffsetInstant = () => z.stringFormat('datetime', OFFSET_INSTANT_PATTERN);
