import type { SessionChat } from '@oppenheimer/frontend-consumer';
import type { HeldFile } from '../../../hooks/use-held-files';

/**
 * How long the words wait after the last file's upload answers. The upload
 * answers once the host has been told to fetch the file, not once its path
 * is in the prompt: the host still pulls it and pastes it (in the order sent,
 * on the session's lane), and words typed before that land ahead of the
 * paths, or Enter sends without them. The protocol has no frame for "pasted"
 * yet; when it does, this wait is that frame, and goes.
 */
const FILES_SETTLE_MS = 1500;

type PastedFiles =
  | { stopped: false }
  | {
      stopped: true;
      /** Why one did not arrive; none when the terminal went away. */
      error: Error | null;
      /** The files the next try leaves out: none for an agent whose prompt it
       * empties first, nor once a question opened, which may have taken them. */
      landed: string[];
    };

/**
 * Puts a message's files in the agent's prompt, one after another, so their
 * paths read in the order they were picked: resolves once the words can follow.
 *
 * None is pasted while the agent asks something. A question that opens
 * meanwhile takes a path for its own keys, and Grok's drops the ones already
 * there, so they all go again once it is answered. A prompt that cannot be
 * emptied first can then name one twice, and never misses one.
 */
export async function pasteFiles(
  chat: SessionChat,
  files: readonly HeldFile[],
  put: (file: File) => Promise<void>,
): Promise<PastedFiles> {
  for (;;) {
    if (!(await chat.started())) return { stopped: true, error: null, landed: [] };
    const emptied = await chat.emptyPrompt();
    const landed: string[] = [];
    let pasting = false;
    let asked = false;
    let release: ((left: boolean) => void) | null = null;
    const off = chat.subscribe(() => {
      asked ||= pasting && chat.snapshot().asking === 'open';
    });
    const stopped = (error: Error | null): PastedFiles => ({
      stopped: true,
      error,
      landed: emptied || asked ? [] : landed,
    });
    try {
      for (const { id, file } of files) {
        if (!(await chat.started({ filesIn: pasting }))) return stopped(null);
        if (asked) break;
        pasting = true;
        release ??= chat.pastingFiles();
        await put(file);
        landed.push(id);
      }
      if (!asked) await new Promise((settled) => setTimeout(settled, FILES_SETTLE_MS));
    } catch (error) {
      return stopped(error instanceof Error ? error : new Error(String(error)));
    } finally {
      off();
      release?.(!emptied && landed.length > 0);
    }
    if (!asked) return { stopped: false };
  }
}
