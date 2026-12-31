import { SESSION_SHARED_FILE_NAME_MAX, type SessionSharedFile } from '@oppenheimer/shared';
import { promptText } from '../tools/bot-prompt-text.policy';
import { cut, fenceUntrusted } from '../tools/bot-tool-text.policy';

/**
 * The files a session's agent shared (`runner sessions send-file`) as a bot reads them: each by its
 * name, type, size, caption and id, the way `get_session` and `sessions_read`
 * list them and `show_session_file` names one. The agent wrote the name and
 * the caption, so they are data and go inside the fence. Pure.
 */

/** The most of a caption one line shows. */
const CAPTION_MAX = 200;

/** The media types `show_session_file` can show: an image the host kept a preview of. */
export function isShowableSharedFile(file: Pick<SessionSharedFile, 'mediaType' | 'hasPreview'>) {
  return file.hasPreview && file.mediaType.startsWith('image/');
}

/** A size as people read it: bytes, KB or MB. */
export function sharedFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** One file, as a line inside the fence. */
export function sharedFileLine(file: SessionSharedFile): string {
  const showable = isShowableSharedFile(file)
    ? promptText('sessions/tools.shared-file-can-be-shown')
    : '';
  const caption = file.caption ? `: ${cut(file.caption, CAPTION_MAX)}` : '';
  return `- id ${file.id} "${cut(file.name, SESSION_SHARED_FILE_NAME_MAX)}" [${file.mediaType}; ${sharedFileSize(file.size)}${showable}]${caption}`;
}

/**
 * The lines a session read adds for the files its agent shared, newest last,
 * fenced as the session's output; none when it shared nothing.
 */
export function describeSharedFiles(files: readonly SessionSharedFile[]): string[] {
  if (!files.length) return [];
  return [
    promptText('sessions/tools.shared-files-header', {
      filesCount: String(files.length),
      fenceUntrusted: fenceUntrusted('session_files', files.map(sharedFileLine).join('\n')),
    }),
    `  ${promptText('sessions/tools.shared-files-how-to-show')}`,
  ];
}
