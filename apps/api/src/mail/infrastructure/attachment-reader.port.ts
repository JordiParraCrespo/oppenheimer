import type { BotImageMimeType } from '@oppenheimer/shared';

/** What one attachment is to a bot: text it can read, an image to show, or neither. */
export type AttachmentReading =
  | { kind: 'text'; format: string; text: string; truncated: boolean }
  | { kind: 'image'; mimeType: BotImageMimeType }
  | ({ kind: 'unreadable'; reason: string } & AttachmentUnread);

/** Why it is neither: a kind of file that is not opened, a scan with no text, or a file that broke. */
export type AttachmentUnread =
  | { why: 'damaged' | 'scan' | 'untyped' }
  | { why: 'type'; type: string };

/**
 * Reads an attachment's bytes as a bot can take them: PDFs, Word, Excel and
 * PowerPoint files, text, CSV and HTML as text; images as images. Nothing is
 * ever run, and archives are never unpacked.
 */
export interface AttachmentReaderPort {
  read(file: { filename: string; mimeType: string; bytes: Buffer }): Promise<AttachmentReading>;
}

/** The most text one attachment hands the bot. */
export const ATTACHMENT_TEXT_MAX = 10_000;
