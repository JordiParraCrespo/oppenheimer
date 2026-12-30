import { ArgumentInvalidException } from '@oppenheimer/backend-ddd/domain';
import { CursorCodec } from '@oppenheimer/backend-ddd/paging';
import { BOT_DOCUMENT_NAMES, type BotDocumentName } from '@oppenheimer/shared';

/** The largest revision number the column holds (`integer`). */
const REVISION_MAX = 2_147_483_647;

/**
 * Where a walk down one document's revisions stands, as the client holds it:
 * opaque, base64url JSON of the document it was issued for and the last
 * revision's number. A document's revisions are numbered from 1 and
 * `UQ_bot_document_revision` makes the number unique within it, so the number
 * is the whole key: a revision written between two pages is above the cursor
 * and never read twice.
 */
export function encodeBotRevisionCursor(name: BotDocumentName, afterRevision: number): string {
  return CursorCodec.encode({ n: name, r: String(afterRevision) });
}

/**
 * A cursor back from the client, for the document it now asks for: the
 * revision to read below. Anything this API did not issue for that document
 * is a 400: a cursor from the soul compared against the instructions would
 * page through nonsense.
 */
export function decodeBotRevisionCursor(text: string, name: BotDocumentName): number {
  const invalid = () =>
    new ArgumentInvalidException('`cursor` is not a cursor this list issued for this document');
  const fields = CursorCodec.decode(text, ['n', 'r']);
  if (!fields) throw invalid();
  const { n, r } = fields;
  const revision = /^[1-9]\d{0,9}$/.test(r) ? Number(r) : Number.NaN;
  if (
    !(BOT_DOCUMENT_NAMES as readonly string[]).includes(n) ||
    !Number.isInteger(revision) ||
    revision > REVISION_MAX
  ) {
    throw invalid();
  }
  if (n !== name) {
    throw new ArgumentInvalidException(
      `\`cursor\` was issued for the \`${n}\` document; this request asks for \`${name}\``,
    );
  }
  return revision;
}
