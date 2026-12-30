export {
  ApiClient,
  type ApiClientOptions,
  type RequestOptions,
} from './lib/client';
export {
  configDir,
  DEFAULT_API_URL,
  DEFAULT_PROFILE,
  listProfiles,
  type Profile,
  readProfile,
  removeProfile,
  resolveProfile,
  saveProfile,
} from './lib/config';
export {
  CliError,
  ExitCode,
  type ExitCodeValue,
  NotLoggedInError,
} from './lib/errors';
export { createProgram, VERSION } from './program';
