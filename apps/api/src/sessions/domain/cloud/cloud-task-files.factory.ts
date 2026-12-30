import type { SessionFileMediaType } from '@oppenheimer/shared/protocol';
import type { CloudTaskFile } from './cloud-task.policy';

/**
 * A cloud session's files as its task lists them: each file's type beside
 * the link it is downloaded from, in order (`cloudTaskWithFiles`).
 */
export function cloudTaskFilesOf(
  files: readonly { mediaType: SessionFileMediaType }[],
  urls: readonly string[],
): CloudTaskFile[] {
  return files.map((file, i) => ({ url: urls[i] ?? '', mediaType: file.mediaType }));
}
