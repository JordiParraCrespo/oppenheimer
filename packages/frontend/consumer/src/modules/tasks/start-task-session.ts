import type { StartTaskSessionInput } from './tasks.repository';

/**
 * A start's folder that is the host's home: only the host can say its path,
 * so the start asks it before posting. A marker, never a path, so it cannot
 * reach the API as one.
 */
export const HOST_HOME = Symbol('host home');

type HostSession = Extract<StartTaskSessionInput, { session: unknown }>['session'];

/** New session's folder session, in the host's home before the host has named it. */
export type HostHomeSessionInput = Omit<Extract<HostSession, { folder: string }>, 'folder'> & {
  folder: typeof HOST_HOME;
};

type HostHomeStart = Omit<StartTaskSessionInput, 'session' | 'cloud'> & {
  session: HostHomeSessionInput;
  cloud?: never;
};

export type StartTaskSessionVariables = { id: string } & (StartTaskSessionInput | HostHomeStart);

/** Whether a start asks for the host's home, which the host has still to name. */
export function inHostHome(input: StartTaskSessionInput | HostHomeStart): input is HostHomeStart {
  return input.session?.folder === HOST_HOME;
}
