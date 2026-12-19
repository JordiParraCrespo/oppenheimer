'use client';

/**
 * Query key factory for the Inbox. Its items are read through their sources'
 * own keys; what is the Inbox's alone is the caller's marks, announced by
 * `inboxMark.changed` (read by the keys the sources hold: `lookup` on every
 * read of the Inbox, `gap` for keys a source brought since, by those keys),
 * and the reports sent to it, announced by
 * `inboxReport.changed`. A report's pictures never change under their ids, so
 * they sit beside the list, not under it: an event that refetches the list
 * leaves them alone. Apart from the hooks so the stream's table and the
 * persistence list, which load with the console, do not bring the Inbox's
 * composition with them.
 */
export const inboxKeys = {
  all: ['inbox'] as const,
  marks: () => [...inboxKeys.all, 'marks'] as const,
  markLookup: () => [...inboxKeys.marks(), 'lookup'] as const,
  markGap: (itemKeys: readonly string[]) => [...inboxKeys.marks(), 'gap', itemKeys] as const,
  reports: () => [...inboxKeys.all, 'reports'] as const,
  reportImages: () => [...inboxKeys.all, 'report-images'] as const,
  reportImage: (reportId: string, imageId: string) =>
    [...inboxKeys.reportImages(), reportId, imageId] as const,
};
