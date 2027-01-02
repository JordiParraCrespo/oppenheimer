import {
  INBOX_REPORT_IMAGE_MAX_BYTES,
  INBOX_REPORT_IMAGE_MIME_TYPES,
  INBOX_REPORT_IMAGE_NAME_MAX,
  INBOX_REPORT_IMAGES_MAX,
  type InboxReportImageMimeType,
} from '@oppenheimer/shared';

/** Whether `mimeType` is one of the picture types a report carries. */
export function isInboxReportImageMimeType(mimeType: string): mimeType is InboxReportImageMimeType {
  return (INBOX_REPORT_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}

/** Whether `count` pictures are more than one report carries. */
export function exceedsInboxReportImages(count: number): boolean {
  return count > INBOX_REPORT_IMAGES_MAX;
}

/** Whether a picture of `sizeBytes` is larger than a report takes. */
export function exceedsInboxReportImageBytes(sizeBytes: number): boolean {
  return sizeBytes > INBOX_REPORT_IMAGE_MAX_BYTES;
}

/**
 * A picture's name as it is kept: its last path segment, without control
 * characters, cut to `INBOX_REPORT_IMAGE_NAME_MAX`. A name is only shown.
 */
export function inboxReportImageName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const printable = [...base].filter((char) => {
    const code = char.charCodeAt(0);
    return code >= 0x20 && code !== 0x7f;
  });
  return printable.join('').trim().slice(0, INBOX_REPORT_IMAGE_NAME_MAX);
}
